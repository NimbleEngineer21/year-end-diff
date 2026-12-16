import {testPage} from "./browser-coverage.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {requested,readOnly} from "../apps/private-recap/permissions.mjs";
import {allowedRead} from "../apps/private-recap/github.mjs";
import {descriptions} from "../apps/private-recap/insights.mjs";
import {handle} from "../apps/private-recap/worker.mjs";
import {createHash} from "node:crypto";

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const env={ORIGIN:"https://private.test",APP_SLUG:"test-app",CLIENT_ID:"fixture",CLIENT_SECRET:"client-material"};
const url=env.ORIGIN;
const token="ghu_fixture";
const secretRepo="an-owner/private-project";
function github(mode, calls) {
  return async (target,init) => {
    const path=new URL(target).pathname;
    calls.push({path,init});
    if(path==="/login/oauth/access_token") return Response.json({access_token:token,expires_in:28800,scope:"",refresh_token:"ignored"});
    if(path==="/applications/fixture/token") return new Response(null,{status:mode==="unconfirmed"?500:204});
    if(path==="/user/installations") return Response.json({total_count:1,installations:mode==="none"?[]:[{id:7,permissions:{pull_requests:"read"}}]});
    if(path==="/user/installations/7/repositories") return Response.json({total_count:mode==="large"?200:1,
      repositories:[{node_id:"PRIVATE_ID",full_name:secretRepo,private:true}]});
    if(path==="/graphql") {
      if(mode==="access") return Response.json({errors:[{message:secretRepo}]});
      const nodes=mode==="empty"?[]:[1,2,3,4,5].map(m=>({repository:{id:mode==="outside"?"OTHER":"PRIVATE_ID"},
        createdAt:"2026-0"+m+"-01T04:01:02Z",mergedAt:"2026-0"+m+"-01T04:01:39Z"}));
      return Response.json({data:{opened:{issueCount:nodes.length,nodes},merged:{issueCount:nodes.length}}});
    }
    throw new Error("Unexpected target");
  };
}
async function start(){
  const r=await handle(new Request(url+"/start"),env);
  const cookie=r.headers.get("set-cookie");
  assert.match(cookie,/HttpOnly; SameSite=Lax/);
  const params=new URL(r.headers.get("location")).searchParams;
  const verifier=cookie.split(";")[0].split("=")[1];
  assert.equal(params.get("code_challenge"),createHash("sha256").update(verifier).digest("base64url"));
  assert.equal(params.get("code_challenge_method"),"S256");
  assert.equal(params.get("redirect_uri"),url+"/callback");
  assert.equal(params.has("scope"),false);
  assert.doesNotMatch(params.toString(),/client-material/);
  return {cookie:cookie.split(";")[0],state:params.get("state"),verifier};
}
function finish(flow,request,origin=url) {
  const body=JSON.stringify({code:"fixture-code",state:flow.state});
  return handle(new Request(url+"/api/recap",{method:"POST",headers:{"content-type":"application/json",
    cookie:flow.cookie,origin,"content-length":String(body.length)},body}),env,request);
}

test("private pages prevent transformations and pin the shipped scripts on both hosts", async()=>{
  const pair = {...env, LEGACY_ORIGIN:"https://legacy.test"};
  for (const origin of [url,pair.LEGACY_ORIGIN]) {
    for (const path of ["/","/installed","/callback"]) {
      const response = await handle(new Request(origin+path),pair);
      assert.equal(response.status,200);
      const cache = response.headers.get("cache-control").split(/,\s*/);
      for (const directive of ["private","no-store","no-transform"]) assert.ok(cache.includes(directive));
      const html = await response.text();
      assert.doesNotMatch(html,/<script\b[^>]*(?:src|nonce)=|cloudflareinsights|posthog/i);
      assert.match(html,/read-only Contents permission allows file access/);
      assert.match(html,/never request files or diffs/);
      const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
        .map(([,code]) => "'sha256-"+createHash("sha256").update(code).digest("base64")+"'");
      assert.equal(hashes.length,2);
      const policy = response.headers.get("content-security-policy").split(/;\s*/);
      assert.deepEqual(policy.filter(rule=>rule.startsWith("script-src")),["script-src "+hashes.join(" ")]);
      assert.ok(policy.includes("connect-src 'self'"));
    }
  }
});

test("private flow binds PKCE and rejects mismatched state and cross-origin calls before exchange", async()=>{
  const flow=await start(), calls=[];
  assert.equal((await finish({...flow,state:"different"},github("",calls))).status,403);
  assert.equal((await finish(flow,github("",calls),"https://other.test")).status,403);
  assert.equal(calls.length,0);
  assert.equal((await handle(new Request(url+"/"),{...env,CLIENT_SECRET:""})).status,503);
});

test("only selected PRs enter the deck and GitHub revocation runs on success and failures",async()=>{
  for(const mode of ["ok","empty","access","outside","none","large","unconfirmed"]){
    const flow=await start(),calls=[];
    const res=await finish(flow,github(mode,calls));
    assert.match(res.headers.get("cache-control"),/no-store/);
    assert.match(res.headers.get("set-cookie"),/Max-Age=0/);
    assert.equal(new URLSearchParams(calls[0].init.body).get("code_verifier"),flow.verifier);
    assert.equal(calls.at(-1).init.method,"DELETE");
    assert.equal(JSON.parse(calls.at(-1).init.body).access_token,token);
    const data=await res.json();
    assert.doesNotMatch(JSON.stringify(data),/PRIVATE_ID|private-project|an-owner|access_token|ghu_fixture|ignored|client-material|04:01:02/);
    if(mode==="ok" || mode==="unconfirmed"){
      assert.equal(data.privateRepositories,1);
      assert.equal(data.opened,5);
      assert.equal(data.cards.at(-1).title,"The Speedrunner");
      assert.equal(!!data.revocationPending,mode==="unconfirmed");
      const search=JSON.parse(calls.find(c=>c.path==="/graphql").init.body);
      for(const v of Object.values(search.variables)) assert.ok(v.includes("author:@me repo:"+secretRepo));
      assert.doesNotMatch(search.query,/body|title|contents|message/);
    } else if(mode==="empty") assert.deepEqual(data.cards,[]);
    else assert.equal(data.error,({none:"install",large:"large",access:"access",outside:"access"})[mode]);
  }
});

test("private browser flow clears the callback, exports a masked PNG, and makes no analytics or third-party requests",async t=>{
  const browser=await chromium.launch();
  const page=await testPage(t, browser, {viewport:{width:390,height:844},reducedMotion:"reduce"});
  page.setDefaultTimeout(5000);
  const errors=[],calls=[],external=[];
  page.on("pageerror",err=>errors.push(err.message));
  const flow=await start();
  await page.context().addCookies([{name:"__Host-yid-flow",value:flow.verifier,url,secure:true,httpOnly:true,sameSite:"Lax"}]);
  await page.route("**/*",async route=>{
    const r=route.request();
    if(new URL(r.url()).origin!==url){external.push(r.url());return route.abort();}
    const body=r.postData();
    const headers=await r.allHeaders();
    if(body) headers["content-length"]=String(body.length);
    const res=await handle(new Request(r.url(),{method:r.method(),headers,body}),env,github("ok",calls));
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
  });
  await page.goto(url);
  assert.equal(await page.locator("#install").getAttribute("href"),"https://github.com/apps/test-app/installations/new");
  if(process.env.YID_SCREENSHOTS) await page.screenshot({path:"output/private-intro.png",fullPage:true});
  assert.ok(await page.locator("#insights").isHidden());
  await page.click("#returning");
  await page.check("#insights");
  await page.click("#change-repos");
  assert.ok(await page.locator("#insights").isHidden());
  assert.equal(await page.locator("#insights").isChecked(),false);
  await page.goto(url+"/installed?installation_id=71");
  assert.equal(page.url(),url+"/");
  assert.match(await page.locator("#gate-copy").innerText(),/Step 2 of 2/);
  assert.equal(await page.locator("#install").isVisible(),false);
  assert.equal(await page.getByRole("link",{name:/Sign in with GitHub to build my recap/}).getAttribute("href"),"/start");
  await page.goto(url+"/callback?code=fixture-code&state="+flow.state);
  await page.locator("#private-result").waitFor().catch(async err=>{throw Error(String(err)+" "+errors+" "+await page.locator("#gate-status").textContent());});
  assert.equal(page.url(),url+"/");
  assert.equal(await page.locator("#public-actions").count(),0);
  assert.equal(await page.locator("#sharing").isVisible(),false);
  assert.doesNotMatch(await page.locator("#stage").innerText(),/undefined|@|private-project/);
  await page.locator("#share").click();
  assert.equal(await page.locator("#sharing").isVisible(),false);
  for(const width of [320,390,820,1280]){
    await page.setViewportSize({width,height:850});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    if(process.env.YID_SCREENSHOTS) await page.screenshot({path:"output/private-"+width+".png",fullPage:true});
  }
  assert.equal(await page.locator("#composer, #share-public").count(),0);
  await page.click("#file-options summary");
  const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#download").click()]);
  assert.equal(await download.failure(),null);
  assert.doesNotMatch(download.suggestedFilename(),/an-owner|private-project/);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  await page.locator("#clear").click();
  await page.locator("#private-entry").waitFor();
  assert.equal(await page.locator("#stage svg").count(),0);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
});

test("old and new sign-ins use their own callback host and never trust a supplied host",async()=>{
  const pair={...env,LEGACY_ORIGIN:"https://old.test"};
  for (const origin of [url,pair.LEGACY_ORIGIN]){
    const response=await handle(new Request(origin+"/start"),pair);
    assert.equal(new URL(response.headers.get("location")).searchParams.get("redirect_uri"),origin+"/callback");
  }
  assert.equal((await handle(new Request("https://unknown.test/start"),pair)).status,403);
});

test("one author across two orgs gets a single deduplicated recap or an explicit failure", async () => {
  for (const mode of ["ok","missing","timeout","busy","limit","upstream"]) {
    const calls = [];
    const base = github("ok",calls);
    const repo = (name,id) => ({node_id:id,full_name:name,private:true});
    const request = async (target,init) => {
      const path = new URL(target).pathname;
      if (path === "/user/installations") return Response.json({total_count:3,
        installations:[7,8,9].map(id=>({id,permissions:{pull_requests:"read"},suspended_at:id===9?"2026-01-01":null}))});
      if (path === "/user/installations/8/repositories") {
        if (mode==="timeout") throw new DOMException("private org details","TimeoutError");
        if (mode==="missing") return new Response(null,{status:404});
        if (mode==="busy") return new Response(null,{status:429});
        if (mode==="upstream") return new Response(null,{status:503});
        return Response.json({total_count:mode==="limit"?101:2,
          repositories:[repo(secretRepo,"PRIVATE_ID"),repo("second-owner/second-project","SECOND_ID")]});
      }
      if (path === "/graphql") {
        const {variables} = JSON.parse(init.body);
        for (const query of Object.values(variables)) {
          assert.match(query,/author:@me/);
          assert.equal(query.split("repo:").length,3);
          assert.ok(query.includes("repo:"+secretRepo));
          assert.ok(query.includes("repo:second-owner/second-project"));
        }
        const nodes=["PRIVATE_ID","SECOND_ID"].map(id=>({repository:{id},
          createdAt:"2026-04-01T00:00:00Z",mergedAt:null}));
        return Response.json({data:{opened:{issueCount:2,nodes},merged:{issueCount:0}}});
      }
      assert.notEqual(path,"/user/installations/9/repositories");
      return base(target,init);
    };
    const response=await finish(await start(),request);
    const data=await response.json();
    assert.equal(calls.at(-1).init.method,"DELETE");
    assert.doesNotMatch(JSON.stringify(data),/PRIVATE_ID|SECOND_ID|second-owner|private-project|private org details|ghu_fixture/);
    if (mode==="ok") {
      assert.equal(data.opened,2);
      assert.equal(data.repositories,2);
      assert.equal(data.installations,2);
      assert.equal(data.privateRepositories,2);
      assert.ok(data.cards.length);
    } else {
      assert.deepEqual(data,{error:({missing:"access",timeout:"timeout",busy:"busy",limit:"large",upstream:"repositories"})[mode]});
    }
  }
});

test("sign-in separates expired codes from upstream failures and never forwards secrets",async()=>{
  for (const [status,reason] of [[200,"expired"],[400,"expired"],[302,"redirect"],[503,"signin"]]) {
    const res=await finish(await start(),async(target,init)=>{
      assert.equal(target,"https://github.com/login/oauth/access_token");
      assert.equal(init.redirect,"manual");
      assert.equal(init.headers["content-type"],"application/x-www-form-urlencoded");
      return Response.json({error:"bad_verification_code",error_description:"untrusted"},{status});
    });
    assert.equal(res.status,reason==="expired"?401:502);
    assert.deepEqual(await res.json(),{error:reason});
  }
});

test("private totals include blank PRs and older merges without requesting descriptions", async () => {
  const calls = [];
  const base = github("ok", calls);
  let query;
  const response = await finish(await start(), async (target, init) => {
    if (new URL(target).pathname !== "/graphql") return base(target, init);
    query = JSON.parse(init.body);
    const nodes = Array.from({length:100}, (_, i) => ({
      repository:{id:"PRIVATE_ID"}, createdAt:new Date(Date.UTC(2026,10,1,0,0,100-i)).toISOString(),
      mergedAt:null
    }));
    return Response.json({data:{opened:{issueCount:123,nodes}, merged:{issueCount:130}}});
  });
  const data = await response.json();
  assert.match(query.variables.opened,/created:2026-01-01\.\.2026-12-31/);
  assert.match(query.variables.merged,/merged:2026-01-01\.\.2026-12-31/);
  assert.doesNotMatch(query.query,/body|title|contents|message|author|reviews/i);
  assert.deepEqual([data.opened,data.merged,data.sampled],[123,130,100]);
  assert.ok(data.cards.every(c=>!c.id.startsWith("ai-") && !["orchestrator","night-shift","minimalist"].includes(c.id)));
});

async function startEnhanced() {
  const body = JSON.stringify({insights:true});
  const res = await handle(new Request(url+"/start",{method:"POST",headers:{
    origin:url,"content-type":"application/json","content-length":String(body.length)
  },body}),env);
  assert.equal(res.status,200);
  assert.match(res.headers.get("cache-control"),/no-store/);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  const target = new URL((await res.json()).location);
  assert.equal(target.origin,"https://github.com");
  assert.equal(target.searchParams.get("scope"),null);
  return {cookie,state:target.searchParams.get("state")};
}

const privateMarker = "SENSITIVE_TEXT_FIXTURE";
function enhancedGithub(mode,calls) {
  const base = github("ok",calls);
  const viewer = {id:"ACTOR_ID",login:"private-person"};
  const date = "2026-04-11T03:40:00Z";
  const credited = privateMarker+"\nCo-authored-by: Claude <noreply@anthropic.com>";
  const commit = (n, message=credited) => ({sha:n.toString(16).padStart(40,"0"),
    author:{node_id:viewer.id}, repository:{node_id:"PRIVATE_ID"}, parents:n===2?[{},{}]:[{}],
    commit:{author:{date},message}});
  const nodes = Array.from({length:5},(_,i)=>({
    id:"FULL_PR_"+i,number:i+1,repository:{id:"PRIVATE_ID"},createdAt:date,mergedAt:null
  }));
  return async(target,init)=>{
    const u = new URL(target);
    if (u.pathname==="/graphql") {
      const {query,variables} = JSON.parse(init.body);
      calls.push({path:u.pathname,init});
      if(query.includes("query Descriptions")) {
        assert.deepEqual(variables.ids,nodes.map(p=>p.id));
        if(mode==="blocked") return Response.json({errors:[{message:privateMarker}]});
        const bodies = [null,"  ",credited,credited,"> Generated by ChatGPT"];
        return Response.json({data:{nodes:nodes.map((pr,i)=>({...pr,author:viewer,body:bodies[i]}))}});
      }
      const openings = mode==="only-commits"?[]:nodes;
      return Response.json({data:{viewer,opened:{issueCount:openings.length,nodes:openings},merged:{issueCount:0}}});
    }
    if (u.pathname==="/search/commits") {
      calls.push({path:u.pathname,init,q:u.searchParams.get("q")});
      if(u.searchParams.get("q").endsWith(" is:public")) return Response.json({items:[],total_count:0});
      if(mode==="blocked" || mode==="pr-only") return Response.json({message:privateMarker},{status:403});
      const items = [commit(1),commit(2),commit(2),commit(3,privateMarker),
        {...commit(4),author:{node_id:"OTHER_ACTOR"}},
        {...commit(5),commit:{author:{date:"2025-04-11T04:00:00Z"},message:credited}}];
      if(mode==="outside") items.push({...commit(6),repository:{node_id:"OTHER_ID"}});
      if(mode==="paging" && u.searchParams.get("page")==="1") {
        return Response.json({total_count:106,items:Array.from({length:100},(_,i)=>commit(i+30,privateMarker))});
      }
      return Response.json({total_count:mode==="paging"?106:items.length,items});
    }
    if(u.pathname.startsWith("/repos/")) {
      calls.push({path:u.pathname,init});
      if(mode==="blocked") throw new Error(privateMarker);
      return Response.json([commit(1),commit(7),{...commit(8),author:{node_id:"OTHER_ACTOR"}}]);
    }
    return base(target,init);
  };
}

test("explicit consent is bound to one sign-in and cannot be enabled via the callback or a link", async()=>{
  const response = await handle(new Request(url+"/start?insights=true"),env);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const state = new URL(response.headers.get("location")).searchParams.get("state");
  const calls = [];
  const body = JSON.stringify({code:"fixture-code",state,insights:true});
  const headers = {origin:url,cookie,"content-type":"application/json","content-length":String(body.length)};
  const res = await handle(new Request(url+"/api/recap",{method:"POST",headers,body}),env,github("ok",calls));
  assert.equal(res.status,200);
  assert.equal((await res.json()).coverage,undefined);
  assert.equal(calls.length,5);
  assert.doesNotMatch(calls.find(c=>c.path==="/graphql").init.body,/viewer|body|message/);
  const enhanced = await startEnhanced();
  assert.equal((await finish({cookie,state:enhanced.state},github("ok",[]))).status,403);
  for(const origin of ["https://unrelated.test",url]) {
    const payload = JSON.stringify({insights:origin===url?"true":true});
    const denied = await handle(new Request(url+"/start",{method:"POST",headers:{...headers,origin},body:payload}),env);
    assert.equal(denied.status,403);
    assert.equal(denied.headers.has("set-cookie"),false);
  }
});

test("opt-in isolates repo and author, counts each SHA once and never returns raw data",async()=>{
  for(const mode of ["ok","outside","blocked","pr-only","only-commits","paging"]) {
    const calls = [];
    const res = await finish(await startEnhanced(),enhancedGithub(mode,calls));
    assert.equal(res.status,200);
    const text = await res.text();
    assert.doesNotMatch(text,/SENSITIVE_TEXT_FIXTURE|FULL_PR_|PRIVATE_ID|private-project|private-person|ACTOR_ID|anthropic|ghu_fixture|03:40:00|an-owner|[0-9a-f]{40}/i);
    assert.match(res.headers.get("cache-control"),/no-store/);
    assert.ok(calls.every(c=>c.init.cache==="no-store" && c.init.redirect==="manual"));
    assert.equal(calls.at(-1).init.method,"DELETE");
    const searches = calls.filter(c=>c.path==="/search/commits");
    assert.equal(searches.shift().q,"author:private-person author-date:2026-01-01..2026-12-31 is:public");
    assert.equal(searches.length,mode==="paging"?2:1);
    assert.ok(searches.every(c=>c.q==="author:private-person author-date:2026-01-01..2026-12-31 repo:"+secretRepo));
    const paths = calls.filter(c=>c.path.startsWith("/repos/")).map(c=>c.path);
    assert.ok(paths.every(p=>p.startsWith("/repos/"+secretRepo+"/pulls/") && p.endsWith("/commits")));
    const {cards,coverage,opened} = JSON.parse(text);
    assert.equal(opened,mode==="only-commits"?0:5);
    assert.equal(coverage.partial,["outside","blocked","pr-only"].includes(mode));
    assert.equal(coverage.commits,({"only-commits":3,"pr-only":2,blocked:0,paging:104})[mode]??4);
    assert.equal(coverage.descriptions,["only-commits","blocked"].includes(mode)?0:5);
    const byID=Object.fromEntries(cards.map(c=>[c.id,c]));
    if(mode==="blocked") {
      assert.ok(byID.opened);
      assert.equal(byID.commits,undefined);
      assert.equal(byID["ai-credits"],undefined);
    } else {
      assert.equal(byID.commits.value,coverage.commits);
      assert.equal(byID["night-shift"].value,["only-commits","pr-only"].includes(mode)?2:3);
      if(mode!=="only-commits") {
        assert.equal(byID.minimalist.value,2);
        assert.equal(byID.orchestrator,undefined);
        assert.equal(byID["ai-credits"].value,"40%");
        assert.match(byID["ai-credits"].unit,/2 of 5 sampled PR descriptions/);
      }
    }
  }
});

test("private UI opts in once and clears the anonymous deck on exit", async t=>{
  const browser=await chromium.launch();
  const page=await testPage(t, browser, {viewport:{width:375,height:812},reducedMotion:"reduce"});
  page.setDefaultTimeout(6000);
  const calls=[],external=[],errors=[];
  const fixture=enhancedGithub("outside",calls);
  page.on("pageerror",err=>errors.push(err.message));
  page.on("console",msg=>{if(msg.text().includes(privateMarker)) errors.push("text leaked");});
  await page.route("**/*",async route=>{
    const r=route.request(), u=new URL(r.url());
    if(u.origin==="https://github.com" && u.pathname==="/login/oauth/authorize") {
      const callback = url+"/callback?code=fixture-code&state="+u.searchParams.get("state");
      return route.fulfill({contentType:"text/html",body:"<script>location.replace("+JSON.stringify(callback)+")</script>"});
    }
    if(u.origin!==url){external.push(u.origin);return route.abort();}
    const body=r.postData();
    const headers=await r.allHeaders();
    if(body) headers["content-length"]=String(body.length);
    const res=await handle(new Request(r.url(),{method:r.method(),headers,body}),env,fixture);
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
  });
  await page.goto(url+"/installed?insights=true");
  assert.equal(await page.locator("#insights").isChecked(),false);
  await page.locator("#insights").check();
  await page.locator("#sign-in").click();
  await page.locator("#private-result").waitFor().catch(async err=>{
    throw Error(String(err)+" "+errors+" "+new URL(page.url()).pathname+" "+await page.locator("#gate-status").textContent({timeout:300}).catch(()=>"missing"));
  });
  assert.match(await page.locator("#coverage").textContent(),/PR descriptions.*5 of 5/);
  assert.match(await page.locator("#coverage").textContent(),/Commit messages.*4 distinct/);
  assert.match(await page.locator("#coverage-info summary").textContent(),/commit search incomplete/i);
  assert.equal(page.url(),url+"/");
  assert.doesNotMatch(await page.content(),/SENSITIVE_TEXT_FIXTURE|FULL_PR_|private-project|ACTOR_ID|private-person/i);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,""]);
  assert.equal((await page.context().cookies()).length,0);
  await page.locator("#coverage-info summary").click();
  const retry = page.locator("#retry-private a");
  assert.equal(await retry.getAttribute("target"),"_blank");
  assert.equal(await retry.getAttribute("href"),"/#retry");
  assert.equal(await retry.isVisible(),true);
  await page.locator("#clear").click();
  await page.locator("#returning").waitFor();
  assert.ok(await page.locator("#insights").isHidden());
  assert.equal(await page.locator("#insights").isChecked(),false);
  assert.equal(await page.locator("#coverage").textContent(),"");
  await page.goto(url+"/#retry");
  await page.reload();
  await page.locator("#signin-panel").waitFor();
  assert.equal(await page.locator("#insights").isChecked(),false);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
});

test("private Worker keeps observability, persistent bindings and app logging off", async()=>{
  const {readFile} = await import("node:fs/promises");
  const read = file=>readFile(new URL("../apps/private-recap/"+file,import.meta.url),"utf8");
  const config = JSON.parse(await read("wrangler.jsonc"));
  assert.equal(config.logpush,false);
  assert.equal(config.observability.enabled,false);
  assert.equal(config.observability.logs.enabled,false);
  assert.equal(config.observability.logs.invocation_logs,false);
  assert.equal(config.observability.traces.enabled,false);
  for(const key of ["d1_databases","kv_namespaces","r2_buckets","durable_objects","tail_consumers","analytics_engine_datasets"]) {
    assert.equal(config[key],undefined);
  }
  for(const file of ["worker.mjs","github.mjs","insights.mjs","permissions.mjs","client.js","story.js","page.generated.mjs"]) {
    assert.doesNotMatch(await read(file),/console\.|caches\.|indexedDB|localStorage|sessionStorage|sendBeacon/);
  }
});

test("a failed opt-in clears consent and a retry requires another explicit choice", async t => {
  const browser = await chromium.launch();
  const page = await testPage(t, browser, {viewport:{width:320,height:680}});
  page.setDefaultTimeout(5000);
  const starts = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/start") {
      starts.push([request.method(),request.postDataJSON()]);
      return route.fulfill({json:{location:"https://other.test/"}});
    }
    if (path === "/api/recap") {
      return route.fulfill({json:{cards:[],coverage:{descriptions:0,commits:0}}});
    }
    const result = await handle(new Request(request.url()), env);
    return route.fulfill({body:await result.text(),headers:Object.fromEntries(result.headers)});
  });
  await page.goto(url+"/installed?setup_action=request");
  assert.match(await page.locator("#gate-status").innerText(),/approval is pending/);
  await page.goto(url+"/callback?code=fixture&state=fixture");
  await page.getByText(/No PRs or matching commits/).waitFor();
  assert.equal(page.url(),url+"/");
  assert.equal(await page.locator("#deck-player").isVisible(),false);
  const consent = page.locator("#insights");
  await consent.check();
  await page.locator("#sign-in").click();
  await page.getByText(/didn’t complete sign-in/).waitFor();
  assert.equal(await consent.isChecked(),false);
  assert.equal(await consent.isEnabled(),true);
  assert.deepEqual(starts,[["POST",{insights:true}]]);
  assert.equal(page.url(),url+"/");
});

test("transport failures give actionable results without forwarding provider details", async () => {
  for (const [expected,request] of [
    ["format",async () => new Response("unreadable")],
    ["connection",async () => {throw new Error(secretRepo)}],
    ["signin",async () => Response.json({error:secretRepo})],
    ["expired",async () => new Response(null,{status:401})],
    ["access",async () => new Response(null,{status:403})],
    ["busy",async () => new Response(null,{status:403,headers:{"retry-after":"60"}})]
  ]) {
    const res = await finish(await start(),request);
    assert.deepEqual(await res.json(),{error:expected});
  }
});

test("bad installation scope stops collection and revocation failures stay visible", async () => {
  const fixture = github("ok",[]);
  for (const mode of ["scope","offline","revoke"]) {
    const paths = [];
    const res = await finish(await start(),async (target,init) => {
      const path = new URL(target).pathname;
      paths.push(path);
      if (mode==="scope" && path==="/user/installations") {
        return Response.json({installations:[{id:7,permissions:{}}],total_count:1});
      }
      if ((mode==="offline" && path==="/user/installations") ||
          (mode==="revoke" && init.method==="DELETE")) throw new Error(secretRepo);
      return fixture(target,init);
    });
    const data = await res.json();
    assert.equal(paths.at(-1),"/applications/fixture/token");
    if (mode==="revoke") {
      assert.equal(data.revocationPending,true);
      assert.ok(data.cards.length);
    } else {
      assert.deepEqual(data,{error:mode==="scope"?"access":"installations"});
      assert.ok(!paths.includes("/graphql"));
    }
  }
});

test("private history follows scoped cursors, preserves totals and reads older descriptions only with consent", async () => {
  for (const mode of ["standard","full","overlap","limited","outside","timeout","changed","ceiling"]) {
    const enhanced = mode !== "standard";
    const calls = [], pages = [], ids = [];
    const base = github("ok",calls);
    const viewer = {id:"ACTOR_ID",login:"member_work"};
    const total = mode==="ceiling" ? 1205 : 237;
    const request = async (target,init) => {
      const u = new URL(target);
      if (u.pathname==="/search/commits") return Response.json({items:[],total_count:0});
      if (u.pathname.startsWith("/repos/")) return Response.json([]);
      if (u.pathname!=="/graphql") return base(target,init);
      const {query,variables} = JSON.parse(init.body);
      if (variables.ids) {
        ids.push(...variables.ids);
        return Response.json({data:{nodes:variables.ids.map(id=>({id,repository:{id:"PRIVATE_ID"},author:viewer,
          commits:{totalCount:0,nodes:[]},body:id==="PR_221" ? "Generated by Codex" : null}))}});
      }
      pages.push({query,variables});
      const offset = Number(variables.after?.slice(7) ?? 0);
      if (offset && mode==="limited") return Response.json({errors:[{type:"RATE_LIMITED"}]});
      if (offset && mode==="timeout") throw new DOMException("timeout","TimeoutError");
      const nodes = Array.from({length:Math.min(100,total-offset)},(_,i)=>{
        const number = offset+i+1;
        return {id:mode==="overlap" && number===101 ? "PR_100" : "PR_"+number,number,
          repository:{id:mode==="outside" && offset ? "OTHER" : "PRIVATE_ID"},
          createdAt:new Date(Date.UTC(2026,11,1,0,0,-number)).toISOString(),mergedAt:null};
      });
      return Response.json({data:{viewer,opened:{nodes,issueCount:offset && mode==="changed" ? 241 : total,
        pageInfo:{hasNextPage:offset+100<total,endCursor:"cursor_"+(offset+100)}},merged:{issueCount:181}}});
    };
    const res = await finish(enhanced ? await startEnhanced() : await start(),request);
    const data = await res.json();
    assert.equal(calls.at(-1).init.method,"DELETE");
    assert.doesNotMatch(JSON.stringify(data),/PR_221|cursor_|member_work|PRIVATE_ID|private-project|Generated by Codex/);
    if (mode==="outside") { assert.equal(data.error,"access"); continue; }
    const expected = ({limited:100,timeout:100,changed:100,overlap:236,ceiling:1000})[mode] ?? total;
    assert.deepEqual([data.opened,data.merged,data.sampled],[total,181,expected],mode);
    assert.equal(pages.length, mode==="ceiling"?10:mode==="timeout"?3:expected===100?2:3);
    for (const [i,{query,variables}] of pages.entries()) {
      assert.match(variables.opened,/author:@me repo:an-owner\/private-project created:2026-/);
      assert.equal(variables.after,i ? "cursor_"+(mode==="timeout"?100:i*100) : undefined);
      assert.equal(query.includes("after:$after"),i>0);
      assert.doesNotMatch(query,/body|title|contents|message/);
    }
    assert.equal(ids.length,enhanced && mode!=="limited"?expected:0);
    if (!enhanced) { assert.equal(data.coverage,undefined); continue; }
    assert.equal(data.coverage.partial,expected<total);
    assert.equal(data.coverage.descriptions,mode==="limited"?0:expected);
    assert.equal(data.cards.some(c=>c.id==="ai-credits"),expected>=221);
  }
});

test("only scoped private reads retry, preserving consent, coverage and one-time credentials",async()=>{
  for (const mode of ["recover","timeout","stop","limit","failed","graphql"]) {
    const calls=[], pages=[];
    const base=enhancedGithub("ok",calls);
    let graphql=0;
    const request=async (target,init)=>{
      const u=new URL(target);
      if (u.pathname==="/graphql" && ++graphql===1 && mode==="graphql") {
        return Response.json({errors:[{type:"TIMEOUT"}]});
      }
      if (u.pathname==="/search/commits") {
        if(u.searchParams.get("q").endsWith(" is:public")) return base(target,init);
        pages.push(target);
        if (mode==="timeout" && pages.length===1) throw new DOMException("timeout","TimeoutError");
        if (mode==="failed" && pages.length===2) return Response.json({},{status:502});
        if(mode==="limit") return Response.json({},{status:429});
        if (pages.length===1 && mode!=="graphql") {
          const data=await (await base(target,init)).json();
          return Response.json({...data,incomplete_results:true},{headers:mode==="stop"?{"x-ratelimit-remaining":"0"}:{}});
        }
      }
      return base(target,init);
    };
    const res=await finish(await startEnhanced(),request);
    const data=await res.json();
    assert.equal(res.status,200);
    assert.equal(pages.length,["recover","timeout","failed"].includes(mode)?2:1,mode);
    assert.equal(new Set(pages).size,1);
    assert.equal(calls.filter(c=>c.path==="/login/oauth/access_token").length,1);
    assert.equal(calls.filter(c=>c.init.method==="DELETE").length,1);
    assert.equal(data.coverage.partial,["limit","stop","failed"].includes(mode),mode);
    assert.equal(data.coverage.commits,mode==="limit"?2:4);
    assert.doesNotMatch(JSON.stringify(data),/PRIVATE_ID|private-project|SENSITIVE_TEXT_FIXTURE|ghu_fixture/);
  }
});

test("Contents is read-only and installation approval never opts a user in",async()=>{
  assert.deepEqual(requested,{pull_requests:"read",contents:"read"});
  assert.ok(readOnly({...requested,metadata:"read"},true));
  assert.ok(!readOnly({pull_requests:"read"},true));
  for (const extra of [{},{contents:"read"},{contents:"write"},{issues:"read"}]) {
    for (const optedIn of [false,true]) {
      const calls=[], fixture=optedIn?enhancedGithub("ok",calls):github("ok",calls);
      const res=await finish(optedIn?await startEnhanced():await start(),async (target,init)=>{
        if (new URL(target).pathname==="/user/installations") {
          return Response.json({total_count:1,installations:[{id:7,
            permissions:{metadata:"read",pull_requests:"read",...extra}}]});
        }
        return fixture(target,init);
      });
      assert.equal(calls.at(-1).init.method,"DELETE");
      const data=await res.json();
      if (extra.contents==="write" || extra.issues) {
        assert.deepEqual(data,{error:"access"});
        assert.equal(calls.length,2);
        continue;
      }
      assert.equal(res.status,200);
      assert.equal(Boolean(data.coverage),optedIn);
      const reads=calls.slice(1,-1);
      assert.equal(reads.some(c=>c.path==="/search/commits"),optedIn);
      for (const {path,init} of reads) {
        assert.equal(init.cache,"no-store");
        assert.equal(init.redirect,"manual");
        assert.equal(init.headers.accept,"application/vnd.github+json");
        if (path==="/graphql") {
          const {query}=JSON.parse(init.body);
          assert.doesNotMatch(query,/\b(mutation|object|tree|blob|files?|diff|patch|archive|content|text|email|entries|source)\b/i);
          if (!optedIn) assert.doesNotMatch(query,/\b(body|message|commits|mergeCommit)\b/);
        } else {
          assert.ok(!init.method || init.method==="GET");
          assert.ok(path==="/user/installations/7/repositories" ||
            (optedIn && (path==="/search/commits" || /^\/repos\/an-owner\/private-project\/pulls\/\d+\/commits$/.test(path))));
        }
      }
    }
  }
});

test("even with Contents approved, only fixed history operations are permitted",()=>{
  for (const path of ["contents/README.md","git/blobs/abc","git/trees/abc","commits/abc",
    "compare/a...b","pulls/1/files","pulls/1.diff","pulls/1.patch","zipball","tarball"]) {
    assert.equal(allowedRead("/repos/team/repo/"+path,"insights",true),false);
  }
  const list="/repos/team/repo/pulls/1/commits?per_page=100";
  assert.ok(allowedRead(list,"insights",true));
  assert.ok(!allowedRead(list,"insights",false));
  assert.ok(!allowedRead(list,"insights",true,{method:"PUT"}));
  assert.ok(!allowedRead(list,"unknown",true));
  const queryFor = query=>({method:"POST",body:JSON.stringify({query})});
  const query = descriptions(true);
  assert.ok(allowedRead("/graphql","insights",true,queryFor(query)));
  assert.ok(!allowedRead("/graphql","insights",false,queryFor(query)));
  assert.ok(!allowedRead("/graphql","insights",true,queryFor(query.replace("oid","oid tree { id }"))));
  assert.ok(!allowedRead("/graphql","insights",true,{method:"GET"}));
});
