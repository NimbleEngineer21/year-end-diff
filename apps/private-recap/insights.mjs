// All sets and GitHub records are request-local. Only counts and fixed status
// codes reach the viewer. Never return a GitHub error or a repository name.
import {githubTime,hasCredit} from "./page.generated.mjs";

const fields = "oid authoredDate message author{user{id}} parents(first:1){totalCount}";
export const descriptions = withCommits => `query Descriptions($ids:[ID!]!){
  nodes(ids:$ids){... on PullRequest {id repository{id} author{login} body
    ${withCommits ? `commits(first:20){totalCount nodes{commit{${fields}}}}
      mergeCommit{${fields}}` : ""}
  }}
}`;
const validID = v => typeof v === "string" && /^[a-z0-9_-]+={0,2}$/i.test(v);
function reason(error) {
  switch (error?.message) {
    case "busy": return "limit";
    case "timeout": return "timeout";
    case "access": case "expired": return "access";
    default: return "partial";
  }
}

export async function insights({viewer, sample, groups, repos, year, get, graphql}) {
  const sources = {public:0,selected:0,pulls:0,checkedPulls:0,groups:groups.length,completed:0,
    publicIssue:null,selectedIssue:null,pullIssue:null,descriptionIssue:null};
  const credits = {scanned:[0,0,0],counts:[0,0,0],blank:0,overnight:0,partial:false,prFallback:false,sources};
  if (!validID(viewer?.id) || typeof viewer.login !== "string" || !/^[a-z0-9_-]{1,100}$/i.test(viewer.login)) {
    credits.partial = true;
    sources.descriptionIssue = sources.publicIssue = sources.selectedIssue = sources.pullIssue = "partial";
    return credits;
  }
  const login = viewer.login.toLowerCase();
  const seen = new Map();
  const pulls = new Map();
  for (const pr of sample) {
    if (validID(pr.id) && Number.isSafeInteger(pr.number) && pr.number > 0 && repos.has(pr.repo) && !pulls.has(pr.id)) {
      pulls.set(pr.id,pr);
    }
  }
  const ids = [...pulls.keys()];
  let foundPrivatePR = false;
  let foundPrivateIndex = false;
  const checked = new Set(), complete = new Set();
  const deadline = Date.now()+24000;
  const available = () => Date.now() < deadline;

  // Prefer a public match over a selected-repo match over a PR-only match.
  // The final breakdown is independent of the order in which pages arrive.
  function count(source, author, date, message, parents, sha) {
    if (author !== viewer.id) return;
    const at = new Date(githubTime(date));
    if (at.getUTCFullYear() !== year || typeof message !== "string" || !Number.isSafeInteger(parents) ||
        parents < 0 || typeof sha !== "string" || !/^[0-9a-f]{40,64}$/i.test(sha)) return;
    sha = sha.toLowerCase();
    const existing = seen.get(sha);
    if (existing === "public" || existing === source || (existing && source === "pulls")) return;
    seen.set(sha,source);
    if (existing) return;
    const kind = parents > 1 ? 1 : 2;
    credits.scanned[kind]++;
    if (hasCredit(message)) {
      credits.counts[kind]++;
      if (at.getUTCHours() < 6) credits.overnight++;
    }
  }
  function restCommit(source,item) {
    count(source,item?.author?.node_id,item?.commit?.author?.date,item?.commit?.message,
      Array.isArray(item?.parents) ? item.parents.length : null,item?.sha);
  }
  function pullCommit(c) {
    count("pulls",c?.author?.user?.id,c?.authoredDate,c?.message,c?.parents?.totalCount,c?.oid);
  }

  // Read commit metadata alongside the opted-in descriptions. The PR endpoint
  // can fill gaps even if private commit search is unavailable to the App.
  let includeCommits = true;
  async function checkBatch(batch) {
    try {
      const nested = includeCommits;
      let {data,errors} = await graphql(descriptions(nested),{ids:batch},available);
      if (errors?.length) {
        // Fall back to bodies alone on subsequent pages if nested reads fail.
        if (!data?.nodes?.some(node=>node?.commits)) includeCommits = false;
        const denied = errors.some(e=>e.type==="FORBIDDEN");
        sources.pullIssue = denied ? "access" : "partial";
        if (nested && denied && !data?.nodes?.some(Boolean) && available()) {
          ({data} = await graphql(descriptions(false),{ids:batch},available));
        }
      }
      for (const node of data?.nodes ?? []) {
        if (!batch.includes(node?.id) || checked.has(node.id) || node.repository?.id !== pulls.get(node.id).repo ||
            node.author?.login?.toLowerCase() !== login || (node.body !== null && typeof node.body !== "string")) continue;
        checked.add(node.id);
        credits.scanned[0]++;
        if (!(node.body ?? "").trim()) credits.blank++;
        if (hasCredit(node.body)) credits.counts[0]++;
        pullCommit(node.mergeCommit);
        const list = node.commits;
        if (!Array.isArray(list?.nodes)) continue;
        if (list.totalCount && repos.get(node.repository.id).private) foundPrivatePR = true;
        for (const entry of list.nodes) pullCommit(entry?.commit);
        if (list.nodes.length === list.totalCount && list.nodes.every(entry=>entry?.commit?.oid)) complete.add(node.id);
      }
    } catch (e) { sources.descriptionIssue ||= reason(e); }
  }
  async function examinePulls() {
    // Reserve time for REST supplementation. No unbounded requests per PR.
    let i=0;
    for (; i<ids.length && Date.now()<deadline-3000; i+=150) {
      const jobs = [];
      for (let j=i; j<Math.min(ids.length,i+150); j+=50) jobs.push(checkBatch(ids.slice(j,j+50)));
      await Promise.all(jobs);
    }
    if (checked.size !== sample.length) sources.descriptionIssue ||= i<ids.length ? "timeout" : "partial";
    const pending = ids.filter(id=>!complete.has(id) && checked.has(id));
    async function supplement(id) {
      const pr = pulls.get(id);
      try {
        const items = await get("/repos/"+repos.get(pr.repo).full_name+"/pulls/"+pr.number+"/commits?per_page=100",available);
        if (!Array.isArray(items)) throw new Error();
        if (items.length && repos.get(pr.repo).private) foundPrivatePR = true;
        for (const item of items) restCommit("pulls",item);
        if (items.length < 100) complete.add(id);
      } catch (e) { sources.pullIssue ||= reason(e); }
    }
    for (let j=0; j<Math.min(20,pending.length) && available(); j+=3) {
      await Promise.all(pending.slice(j,Math.min(20,j+3)).map(supplement));
    }
    sources.checkedPulls = complete.size;
    if (complete.size !== sample.length) sources.pullIssue ||= available() ? "partial" : "timeout";
  }

  async function search() {
    // Public visibility must be explicit on both the query and the result.
    // All other queries are bound to installation IDs and exact repo groups.
    const queue = [" is:public",...groups].map(names=>({names,page:1,source:names===" is:public"?"public":"selected"}));
    let remaining=24;
    async function pageOf(job) {
      const {names,page,source} = job;
      const key = source+"Issue";
      const q = "author:"+login+" author-date:"+year+"-01-01.."+year+"-12-31"+names;
      const params = new URLSearchParams({q,sort:"author-date",order:"desc",per_page:"100",page:String(page)});
      try {
        const data = await get("/search/commits?"+params,()=>{
          if (remaining <= queue.length || !available()) return false;
          remaining--;
          return true;
        });
        if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total_count) || data.total_count < 0) throw new Error();
        const expected = Math.min(100,data.total_count-(page-1)*100);
        if (data.incomplete_results || data.total_count > 1000 || data.items.length < expected ||
            (page>1 && job.total !== data.total_count)) job.partial = true;
        for (const item of data.items) {
          const repo = repos.get(item?.repository?.node_id);
          if (source === "public" ? item?.repository?.private !== false ||
              (item.repository.visibility && item.repository.visibility !== "public") || repo?.private :
              !repo || !names.split(" ").includes("repo:"+repo.full_name)) {
            job.partial = true;
            continue;
          }
          if (source === "selected") foundPrivateIndex = true;
          restCommit(source,item);
        }
        if (job.partial) sources[key] ||= "partial";
        if (page < 10 && page*100 < data.total_count && data.items.length === 100) {
          return {...job,page:page+1,total:data.total_count};
        }
        if (!job.partial && source==="selected") sources.completed++;
      } catch (e) { sources[key] ||= reason(e); }
    }
    while (remaining && queue.length && available()) {
      const jobs = queue.splice(0, Math.min(3,remaining));
      remaining -= jobs.length;
      queue.push(...(await Promise.all(jobs.map(pageOf))).filter(Boolean));
    }
    for (const job of queue) sources[job.source+"Issue"] ||= remaining ? "timeout" : "budget";
  }
  await Promise.all([search(),examinePulls()]);
  for (const source of seen.values()) sources[source]++;
  // An empty index is not proof of missing access. Flag the discrepancy
  // rather than reporting a complete private history or suggesting a retry.
  if (foundPrivatePR && !foundPrivateIndex) sources.selectedIssue ||= "unverified";
  credits.prFallback = sources.pulls > 0;
  credits.partial = Boolean(sources.publicIssue || sources.selectedIssue || sources.pullIssue || sources.descriptionIssue);
  return credits;
}
