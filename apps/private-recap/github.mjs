// One transaction. The only durable credential is the GitHub App's own secret.
import {insights} from "./insights.mjs";
const accept = {"user-agent":"Year-End-Diff", accept:"application/vnd.github+json"};
const api = "https://api.github.com";
const maxRepos = 100;
export const year = 2026;

export class Unavailable extends Error {}

async function json(request, url, init, stage) {
  try {
    const response = await request(url, {...init, redirect:"manual", cache:"no-store",
      signal:AbortSignal.timeout(stage === "insights" ? 5000 : 12000)});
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
      throw new Unavailable(stage);
    }
    const value = await response.json();
    if (stage === "signin" && value?.error && value.error !== "bad_verification_code") throw new Unavailable("signin");
    return value;
  } catch (e) {
    if (e instanceof Unavailable) throw e;
    if (e?.name === "TimeoutError") throw new Unavailable("timeout");
    if (stage === "signin") throw new Unavailable(e?.name === "SyntaxError" ? "format" : "connection");
    throw new Unavailable(stage);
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

const query = `query Recap($opened:String!, $merged:String!){
  opened:search(query:$opened,type:ISSUE,first:100){
    issueCount nodes{... on PullRequest {createdAt mergedAt repository {id}}}
  }
  merged:search(query:$merged,type:ISSUE,first:1){issueCount}
}`;

const enhancedQuery = query.replace("opened:search","viewer{id login} opened:search")
  .replace("createdAt mergedAt","id number createdAt mergedAt");

async function collect(request, token, enhanced) {
  const headers = {...accept, authorization:"Bearer " + token};
  const get = (path,stage) => json(request, api + path, {headers},stage);
  const installs = await get("/user/installations?per_page=100","installations");
  const active = installs.installations.filter(i => !i.suspended_at);
  if (!active.length) throw new Unavailable("install");
  if (active.length > 10 || installs.total_count > installs.installations.length) throw new Unavailable("large");
  const repos = new Map();
  let installations = 0;
  for (const installation of active) {
    if (!Number.isSafeInteger(installation.id) || installation.permissions?.pull_requests !== "read") {
      throw new Unavailable("access");
    }
    const page = await get("/user/installations/" + installation.id + "/repositories?per_page=100","repositories");
    if (page.total_count > page.repositories.length || page.repositories.length > maxRepos) {
      throw new Unavailable("large");
    }
    if (page.repositories.length) installations++;
    for (const repo of page.repositories) {
      if (!repo.node_id || !/^[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo.full_name)) throw new Unavailable("access");
      repos.set(repo.node_id, repo);
      if (repos.size > maxRepos) throw new Unavailable("large");
    }
  }
  if (!repos.size) throw new Unavailable("install");
  const result = {year, installations, repositories:repos.size, privateRepositories:[...repos.values()].filter(r=>r.private).length,
    opened:0, merged:0, sample:[]};
  const period = year + "-01-01.." + year + "-12-31";
  // App user tokens can also see public activity outside the installation.
  // Bind every search to the actual installation repository list.
  const batches = groups(repos.values());
  let viewer;
  const graphql = (query,variables,stage) => json(request, api+"/graphql", {
    method:"POST", headers:{...headers,"content-type":"application/json"},body:JSON.stringify({query,variables})
  },stage);
  for (let i=0; i<batches.length; i+=3) {
    const pages = await Promise.allSettled(batches.slice(i,i+3).map(names => {
      const scope = "is:pr author:@me" + names;
      const variables = {opened:scope+" created:"+period+" sort:created-desc", merged:scope+" is:merged merged:"+period};
      return graphql(enhanced ? enhancedQuery : query,variables,"search");
    }));
    for (const page of pages) {
      if (page.status === "rejected") throw page.reason;
      const {data,errors} = page.value;
      if (errors?.some(e => e.type === "RATE_LIMITED")) throw new Unavailable("busy");
      if (errors?.length || !Number.isSafeInteger(data?.opened?.issueCount) || !Number.isSafeInteger(data?.merged?.issueCount) ||
          !Array.isArray(data.opened.nodes) || data.opened.nodes.length !== Math.min(100, data.opened.issueCount)) throw new Unavailable("access");
      if (enhanced) {
        if (viewer && viewer.id !== data.viewer?.id) throw new Unavailable("access");
        viewer = data.viewer;
      }
      result.opened += data.opened.issueCount;
      result.merged += data.merged.issueCount;
      for (const pr of data.opened.nodes) {
        const at = Date.parse(pr?.createdAt);
        const merged = Date.parse(pr?.mergedAt);
        if (!repos.has(pr?.repository?.id) || new Date(at).getUTCFullYear() !== year) throw new Unavailable("access");
        result.sample.push({...(enhanced && {id:pr.id,number:pr.number,repo:pr.repository.id}),at, seconds:merged >= at ? Math.round((merged-at)/1000) : null});
      }
    }
  }
  // Return only aggregate metrics and a bounded anonymous timing sample.
  result.sample.sort((a,b)=>b.at-a.at);
  result.sample = result.sample.slice(0,100);
  if (enhanced) {
    result.credits = await insights({viewer,sample:result.sample,groups:batches,repos,year,
      get:path=>get(path,"insights"),graphql:(q,v)=>graphql(q,v,"insights")});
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
