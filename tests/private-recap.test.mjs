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
    assert.equal(calls[0].init.body.get("code_verifier"),flow.verifier);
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
