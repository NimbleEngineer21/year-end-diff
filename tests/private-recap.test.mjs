import test from "node:test";
import assert from "node:assert/strict";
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
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce"});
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
