// One transaction. The only durable credential is the GitHub App's own secret.
import {readOnly} from "./permissions.mjs";
import {descriptions,insights} from "./insights.mjs";
const accept = {"user-agent":"Year-End-Diff", accept:"application/vnd.github+json"};
const api = "https://api.github.com";
const maxRepos = 100;
export const year = 2026;

export class Unavailable extends Error {}

async function json(request, url, init, stage, quota) {
  try {
    const response = await request(url, {...init, redirect:"manual", cache:"no-store",
      signal:AbortSignal.timeout(stage === "insights" ? 5000 : 12000)});
    const left = response.headers.get("x-ratelimit-remaining");
    if (quota && left !== null && /^\d+$/.test(left)) quota.left = Math.min(quota.left, Number(left));
    if (quota && (response.status === 429 || response.headers.has("retry-after") ||
        response.headers.get("x-ratelimit-remaining") === "0")) quota.stopped = true;
    // Never follow a redirect with credentials. GitHub can return an OAuth
    // error document even when the HTTP status is not 200.
    if (stage === "signin" && response.status >= 300 && response.status < 400) throw new Unavailable("redirect");
    if (stage === "signin" && [400,422].includes(response.status)) {
      const failure = await response.json().catch(()=>null);
      throw new Unavailable(failure?.error === "bad_verification_code" ? "expired" : "signin");
    }
    if (!response.ok) {
      const status = response.status;
      if (status === 429 || response.headers.get("x-ratelimit-remaining") === "0" ||
          (status === 403 && response.headers.has("retry-after"))) throw new Unavailable("busy");
      if (status === 401) throw new Unavailable("expired");
      if (status === 403 || status === 404) throw new Unavailable("access");
      const error = new Unavailable(stage);
      error.transient = [500,502,503,504].includes(status);
      throw error;
    }
    const value = await response.json();
    if (stage === "signin" && value?.error && value.error !== "bad_verification_code") throw new Unavailable("signin");
    return value;
  } catch (e) {
    if (e instanceof Unavailable) throw e;
    if (e?.name === "TimeoutError") throw new Unavailable("timeout");
    if (stage === "signin") throw new Unavailable(e?.name === "SyntaxError" ? "format" : "connection");
    const error = new Unavailable(stage);
    error.transient = e instanceof TypeError;
    throw error;
  }
}

function groups(repos) {
  const batches = [];
  for (const repo of repos) {
    const qualifier = " repo:" + repo.full_name;
    // Leave room for the author, date and type within GitHub's query limit.
    if (!batches.length || batches.at(-1).length + qualifier.length > 170) batches.push("");
    batches[batches.length-1] += qualifier;
  }
  if (batches.length > 24) throw new Unavailable("large");
  return batches;
}

function historyQuery(enhanced, more) {
  return `query Recap($opened:String!, ${more ? "$after:String!" : "$merged:String!"}){
    ${enhanced ? "viewer{id login}" : ""}
    opened:search(query:$opened,type:ISSUE,first:100${more ? ",after:$after" : ""}){
      issueCount pageInfo{hasNextPage endCursor}
      nodes{... on PullRequest {id ${enhanced ? "number" : ""} createdAt mergedAt repository {id}}}
    }
    ${more ? "" : "merged:search(query:$merged,type:ISSUE,first:1){issueCount}"}
  }`;
}

// The GraphQL endpoint can read arbitrary repository data. Match the exact
// prebuilt operations, with all user and repository values kept in variables.
const regularQueries = new Set([historyQuery(false,false),historyQuery(false,true)]);
const optedInQueries = new Set([historyQuery(true,false),historyQuery(true,true),
  descriptions(false),descriptions(true)]);

export function allowedRead(path,stage,enhanced,init={}) {
  if (path === "/graphql") {
    if (init.method !== "POST" || !["search","insights"].includes(stage)) return false;
    const {query} = JSON.parse(init.body);
    return (enhanced ? optedInQueries : regularQueries).has(query);
  }
  if (init.method && init.method !== "GET") return false;
  switch (stage) {
    case "installations": return path === "/user/installations?per_page=100";
    case "repositories": return /^\/user\/installations\/\d+\/repositories\?per_page=100$/.test(path);
    case "insights":
      if (!enhanced) return false;
      return path.startsWith("/search/commits?") ||
        /^\/repos\/[a-z\d_-]+\/(?!\.\.?\/)[a-z\d_.-]+\/pulls\/[1-9]\d*\/commits\?per_page=100$/i.test(path);
    default: return false;
  }
}

// These quotas live only for one collection. The OAuth exchange and token
// revocation deliberately stay outside this read-only recovery path.
function reader(request,enhanced) {
  const quotas = {core:{left:Infinity}, graphql:{left:Infinity}, search:{left:24}};
  let retries = 2;
  const transient = errors => errors?.length && errors.every(e =>
    ["TIMEOUT","SERVICE_UNAVAILABLE","INTERNAL"].includes(e.type || e.extensions?.code));
  return async (path, init, stage, reserve = () => true, shortPage = () => false) => {
    // There is no generic repository fetch. Contents allows source access
    // at GitHub, so limit REST to installation metadata and commit lists.
    if (!allowedRead(path,stage,enhanced,init)) throw new Unavailable("access");
    const quota = path === "/graphql" ? quotas.graphql : path.startsWith("/search/") ? quotas.search : quotas.core;
    async function read() {
      if (quota.stopped || quota.left <= 0) throw new Unavailable("busy");
      quota.left--;
      const result = await json(request,api+path,init,stage,quota);
      if (result?.errors?.some(e => e.type === "RATE_LIMITED" || e.extensions?.code === "RATE_LIMITED")) {
        quota.stopped = true;
        throw new Unavailable("busy");
      }
      return result;
    }
    let first, failure;
    try {
      first = await read();
      const errors = first?.errors;
      const interrupted = transient(errors);
      if (errors?.length && !interrupted) return first;
      if (!interrupted && !first?.incomplete_results && !shortPage(first)) return first;
    } catch (error) {
      if (!error.transient && error.message !== "timeout") throw error;
      failure = error;
    }
    if (!quota.stopped && retries) {
      await new Promise(resolve=>setTimeout(resolve,350));
      if (!quota.stopped && quota.left > 0 && retries && reserve()) {
        retries--;
        try {
          const next = await read();
          if (!first || first.errors?.length) {
            if (transient(next?.errors)) {
              throw new Unavailable("timeout");
            }
            return next;
          }
          if (first.items && Array.isArray(next?.items) && Number.isSafeInteger(next.total_count) &&
              next.total_count >= next.items.length &&
              (!next.incomplete_results || next.items.length > first.items.length)) return next;
          if (first.data?.opened && !next?.errors?.length &&
              next?.data?.opened?.nodes?.length >= first.data.opened.nodes.length) return next;
        } catch (error) {
          if (!first || ["access","expired"].includes(error.message)) throw error;
        }
      }
    }
    if (failure) throw failure;
    if (first?.errors?.length) throw new Unavailable("timeout");
    return first;
  };
}

async function collect(request, token, enhanced) {
  const headers = {...accept, authorization:"Bearer " + token};
  const read = reader(request,enhanced);
  const get = (path,stage,reserve) => read(path,{headers},stage,reserve);
  const installs = await get("/user/installations?per_page=100","installations");
  const active = installs.installations.filter(i => !i.suspended_at);
  if (!active.length) throw new Unavailable("install");
  if (active.length > 10 || installs.total_count > installs.installations.length) throw new Unavailable("large");
  const repos = new Map();
  let installations = 0;
  for (const installation of active) {
    if (!Number.isSafeInteger(installation.id) || !readOnly(installation.permissions)) {
      throw new Unavailable("access");
    }
    const page = await get("/user/installations/" + installation.id + "/repositories?per_page=100","repositories");
    if (page.total_count > page.repositories.length || page.repositories.length > maxRepos) {
      throw new Unavailable("large");
    }
    if (page.repositories.length) installations++;
    for (const repo of page.repositories) {
      if (!repo.node_id || !/^[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo.full_name)) throw new Unavailable("access");
      const {node_id,full_name,private:isPrivate,visibility} = repo;
      repos.set(node_id,{full_name,private:isPrivate,visibility});
      if (repos.size > maxRepos) throw new Unavailable("large");
    }
  }
  if (!repos.size) throw new Unavailable("install");
  const result = {year, installations, repositories:repos.size, privateRepositories:[...repos.values()].filter(r=>r.private).length,
    opened:0, merged:0, sample:[]};
  const period = year + "-01-01.." + year + "-12-31";
  // App user tokens can also see public activity outside the installation.
  // PR history always stays within the actual installation repository list.
  const batches = groups(repos.values());
  let viewer;
  const graphql = (query,variables,stage,reserve,shortPage) => read("/graphql", {
    method:"POST", headers:{...headers,"content-type":"application/json"},body:JSON.stringify({query,variables})
  },stage,reserve,shortPage);
  const seen = new Set();
  const queue = batches.map(names => {
    const scope = "is:pr author:@me" + names;
    return {names:new Set(names.trim().split(" ")),page:1,
      opened:scope+" created:"+period+" sort:created-desc",merged:scope+" is:merged merged:"+period};
  });
  // Every group's annual totals come first. Then round-robin the remaining
  // pages. A missed continuation leaves the totals and earlier pages intact.
  let extra = 24, deadline;
  function reserveHistoryRetry() {
    if (extra <= 0 || (deadline !== undefined && Date.now() >= deadline)) return false;
    extra--;
    return true;
  }
  while (queue.length) {
    const more = queue[0].page > 1;
    if (more) {
      deadline ??= Date.now()+12000;
      if (!extra || Date.now() >= deadline) break;
    }
    const jobs = [];
    while (jobs.length < 3 && queue.length && (queue[0].page > 1) === more) {
      if (more && !extra) break;
      if (more) extra--;
      jobs.push(queue.shift());
    }
    const pages = await Promise.allSettled(jobs.map(({opened,merged,after,page}) =>
      graphql(historyQuery(enhanced,more), more ? {opened,after} : {opened,merged}, more ? "insights" : "search",
        reserveHistoryRetry, result => {
          const connection = result?.data?.opened;
          return connection?.nodes?.length < Math.min(100,connection?.issueCount-(page-1)*100);
        })));
    for (const [i,page] of pages.entries()) {
      const job = jobs[i];
      if (page.status === "rejected") {
        if (!more || ["access","expired"].includes(page.reason.message)) throw page.reason;
        if (page.reason.message === "busy") extra = 0;
        continue;
      }
      const {data,errors} = page.value;
      if (errors?.length || !Number.isSafeInteger(data?.opened?.issueCount) || data.opened.issueCount < 0 ||
          !Array.isArray(data.opened.nodes)) throw new Unavailable("access");
      if (enhanced) {
        if (viewer && viewer.id !== data.viewer?.id) throw new Unavailable("access");
        viewer = data.viewer;
      }
      const {issueCount,nodes,pageInfo} = data.opened;
      if (!more) {
        if (!Number.isSafeInteger(data.merged?.issueCount) || data.merged.issueCount < 0 ||
            nodes.length > Math.min(100,issueCount)) throw new Unavailable("access");
        job.total = issueCount;
        result.opened += issueCount;
        result.merged += data.merged.issueCount;
      } else if (issueCount !== job.total || nodes.length > Math.min(100,issueCount-(job.page-1)*100)) {
        continue;
      }
      for (const pr of nodes) {
        const at = Date.parse(pr?.createdAt);
        const merged = Date.parse(pr?.mergedAt);
        const repo = repos.get(pr?.repository?.id);
        if (!repo || !job.names.has("repo:"+repo.full_name) ||
            new Date(at).getUTCFullYear() !== year) throw new Unavailable("access");
        if (seen.has(pr.id)) continue;
        if (pr.id) seen.add(pr.id);
        result.sample.push({...(enhanced && {id:pr.id,number:pr.number,repo:pr.repository.id}),
          at,seconds:merged >= at ? Math.round((merged-at)/1000) : null});
      }
      const cursor = pageInfo?.endCursor;
      if (nodes.length === 100 && job.page < 10 && job.page*100 < issueCount && pageInfo?.hasNextPage &&
          typeof cursor === "string" && cursor && cursor !== job.after) {
        queue.push({...job,page:job.page+1,after:cursor});
      }
    }
  }
  result.sample.sort((a,b)=>b.at-a.at);
  if (enhanced) {
    const nonPublic = [...repos.values()].filter(repo=>repo.private || repo.visibility==="internal");
    result.credits = await insights({viewer,sample:result.sample,groups:groups(nonPublic),repos,year,
      get:(path,reserve)=>get(path,"insights",reserve),graphql:(q,v,reserve)=>graphql(q,v,"insights",reserve)});
    result.sample = result.sample.map(({at,seconds})=>({at,seconds}));
  }
  return result;
}

export async function exchange(env, code, verifier, request = fetch, enhanced = false) {
  const auth = await json(request,"https://github.com/login/oauth/access_token",{
    method:"POST", headers:{...accept, accept:"application/json","content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:env.CLIENT_ID,client_secret:env.CLIENT_SECRET,
      redirect_uri:env.ORIGIN+"/callback",code,code_verifier:verifier}).toString()
  },"signin");
  const token = auth.access_token;
  if (typeof token !== "string" || !token.startsWith("ghu_")) throw new Unavailable("expired");
  let result;
  try {
    if (auth.scope || !Number.isFinite(auth.expires_in)) throw new Unavailable("access");
    result = await collect(request,token,enhanced);
  } catch (error) {
    result = {error:error instanceof Unavailable ? error.message : "unavailable"};
  } finally {
    // Never refresh or persist an authorization. Revoke even when collection fails.
    try {
      const response = await request(api + "/applications/" + env.CLIENT_ID + "/token",{
        method:"DELETE", redirect:"manual", cache:"no-store", signal:AbortSignal.timeout(5000),
        headers:{...accept, authorization:"Basic " + btoa(env.CLIENT_ID+":"+env.CLIENT_SECRET),
          "content-type":"application/json"}, body:JSON.stringify({access_token:token})});
      if (response.status !== 204) result.revocationPending = true;
    } catch {
      result.revocationPending = true;
    }
  }
  return result;
}
