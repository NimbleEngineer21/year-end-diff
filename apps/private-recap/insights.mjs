// Request-local state only. Discard each GitHub page after reducing it to
// counts. No messages, identifiers, or upstream errors enter the deck.
import {githubTime,hasCredit} from "./page.generated.mjs";

const bodies = `query Descriptions($ids:[ID!]!){
  nodes(ids:$ids){... on PullRequest {id repository{id} author{login} body}}
}`;
const validID = v => typeof v === "string" && /^[a-z0-9_-]+={0,2}$/i.test(v);

export async function insights({viewer, sample, groups, repos, year, get, graphql}) {
  const credits = {scanned:[0,0,0],counts:[0,0,0],blank:0,overnight:0,partial:false,prFallback:false};
  if (!validID(viewer?.id) || typeof viewer.login !== "string" || !/^[a-z0-9_-]{1,100}$/i.test(viewer.login)) {
    credits.partial = true;
    return credits;
  }
  const login = viewer.login.toLowerCase();
  const seen = new Set();
  const pulls = new Map();
  for (const pr of sample) {
    if (!validID(pr.id) || !Number.isSafeInteger(pr.number) || pr.number < 1 || !repos.has(pr.repo) || pulls.has(pr.id)) {
      credits.partial = true;
      continue;
    }
    pulls.set(pr.id,pr);
  }
  const ids = [...pulls.keys()];
  const checked = new Set();
  const deadline = Date.now()+18000;
  const available = () => Date.now() < deadline;
  async function checkDescriptions(batch) {
    try {
      const {data,errors} = await graphql(bodies,{ids:batch},()=>Date.now()<descriptionDeadline);
      if (errors?.length) credits.partial = true;
      for (const node of data.nodes) {
        if (!batch.includes(node?.id) || checked.has(node.id) || node.repository?.id !== pulls.get(node.id).repo ||
            node.author?.login?.toLowerCase() !== login || (node.body !== null && typeof node.body !== "string")) continue;
        checked.add(node.id);
        credits.scanned[0]++;
        if (!(node.body ?? "").trim()) credits.blank++;
        if (hasCredit(node.body)) credits.counts[0]++;
      }
    } catch { credits.partial = true; }
  }
  // Keep memory bounded with small batches. Leave time for commit search
  // even when GitHub returns thousands of PRs across several installations.
  const descriptionDeadline = Date.now()+9000;
  for (let i=0; i<ids.length && Date.now()<descriptionDeadline; i+=60) {
    const jobs = [];
    for (let j=i; j<Math.min(ids.length,i+60); j+=20) jobs.push(checkDescriptions(ids.slice(j,j+20)));
    await Promise.all(jobs);
  }
  if (checked.size !== sample.length) credits.partial = true;

  function count(item) {
    if (item?.author?.node_id !== viewer.id) return;
    const at = new Date(githubTime(item.commit?.author?.date));
    if (at.getUTCFullYear() !== year || typeof item.commit?.message !== "string" ||
        !Array.isArray(item.parents) || typeof item.sha !== "string" || !/^[0-9a-f]{40,64}$/i.test(item.sha)) return;
    const sha = item.sha.toLowerCase();
    if (seen.has(sha)) return;
    seen.add(sha);
    const kind = item.parents.length > 1 ? 1 : 2;
    credits.scanned[kind]++;
    if (hasCredit(item.commit.message)) {
      credits.counts[kind]++;
      if (at.getUTCHours() < 6) credits.overnight++;
    }
  }
  // Search all selected groups before paging busy ones. Budget requests
  // across installations. GitHub caps search at 1,000 results per query.
  const queue = groups.map(names => ({names,page:1}));
  for (let remaining=24; remaining && queue.length && available();) {
    const jobs = queue.splice(0, Math.min(3,remaining));
    remaining -= jobs.length;
    const next = await Promise.all(jobs.map(async ({names,page})=>{
      const q = "author:"+login+" author-date:"+year+"-01-01.."+year+"-12-31"+names;
      const params = new URLSearchParams({q,sort:"author-date",order:"desc",per_page:"100",page:String(page)});
      try {
        const data = await get("/search/commits?"+params,()=>{
          // Reserve room for the other installations before retrying.
          if (remaining <= queue.length || !available()) return false;
          remaining--;
          return true;
        });
        if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total_count) || data.total_count < 0) {
          credits.partial = true;
          return;
        }
        if (data.incomplete_results || data.total_count > 1000 ||
            data.items.length < Math.min(100,data.total_count-(page-1)*100)) credits.partial = true;
        for (const item of data.items) {
          const repo = repos.get(item?.repository?.node_id);
          if (!repo || !names.split(" ").includes("repo:"+repo.full_name)) {
            credits.partial = true;
            continue;
          }
          count(item);
        }
        if (page < 10 && page*100 < data.total_count && data.items.length === 100) return {names,page:page+1};
      } catch { credits.partial = true; }
    }));
    queue.push(...next.filter(Boolean));
  }
  if (queue.length) credits.partial = true;
  // Supplement default-branch search with the viewer's own PR commits.
  // This works with read-only PR access even when search omits private work.
  const recent = [...pulls.values()].filter(pr=>checked.has(pr.id)).slice(0,5);
  if (available()) {
    await Promise.all(recent.map(async pr=>{
      const repo = repos.get(pr.repo);
      try {
        const items = await get("/repos/"+repo.full_name+"/pulls/"+pr.number+"/commits?per_page=100",available);
        if (!Array.isArray(items) || items.length >= 100) credits.partial = true;
        for (const item of items) {
          const before = seen.size;
          count(item);
          if (seen.size > before) credits.prFallback = true;
        }
      } catch { credits.partial = true; }
    }));
  } else if (recent.length) credits.partial = true;
  return credits;
}
