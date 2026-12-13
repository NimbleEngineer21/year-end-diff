import {testPage} from "./browser-coverage.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import worker from "../apps/links/worker.mjs";
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const primary = "https://yearenddiff.dev";
const short = "https://mydiff.dev";
const assetCalls = [];
const ASSETS = {
  async fetch(request) {
    assetCalls.push(request.url);
    if (request.url===primary+"/") {
      const html=await readFile(path.join(process.env.YID_FIXTURE_DIR||"output/decks","site-hosted.html"),"utf8");
      return new Response(html.replace("</head>",'<meta name="yid-story-previews" content="1"></head>'),{headers:{"Content-Type":"text/html"}});
    }
    return new Response("",{status:request.url.startsWith(primary+"/share/speedrunner/")?200:404});
  }
};
const serve = input => worker.fetch(new Request(input),{ASSETS});

test("public routes isolate hosts and constrain generated links", async()=>{
  for (const bad of ["/a--b","/a_b","/a%22","/person/9999","/a/2026/x/y","/a/2026/script%3E"]) {
    assert.equal((await serve(short+bad)).status,404);
  }
  assert.equal((await serve("https://unknown.dev/")).status,404);
  assert.equal((await serve(primary+"/secret")).status,404);
  assert.equal((await serve("https://www.mydiff.dev/alex?utm_source=linkedin")).headers.get("location"),short+"/alex?utm_source=linkedin");
  assert.equal((await serve(short+"/?utm_source=linkedin")).headers.get("location"),primary+"/?utm_source=linkedin");
  const html=await (await serve(short+"/Alex/2026/speedrunner?u=other&duet=Sam&cut=repos.hours.opened&utm_source=linkedin&token=secret")).text();
  assert.match(html,/og:image" content="https:\/\/yearenddiff.dev\/share\/speedrunner\/preview.png/);
  assert.ok(html.includes("?u=alex&amp;y=2026&amp;duet=Sam&amp;cut=repos.hours.opened&amp;utm_source=linkedin"));
  assert.doesNotMatch(html,/other|secret/);
  assert.deepEqual(assetCalls,[primary+"/share/speedrunner/"]);
});

test("LinkedIn previews have full descriptions even for long handles", async () => {
  for (const url of [primary+"/",short+"/a",short+"/a/2026",short+"/a/2026/speedrunner",short+"/"+"x".repeat(39)+"/2026/speedrunner"]) {
    const html = await (await serve(url)).text();
    const description = html.match(/og:description" content="([^"]+)"/)?.[1];
    assert.ok(description?.length >= 100 && description.length <= 160, url);
  }
});

test("the player and short links use the same self-contained favicon", async () => {
  const icon = /<link rel="icon" [^>]*href="(data:image\/svg\+xml,[^"]+)"/;
  const player = await (await serve(primary + "/")).text();
  const prompt = await serve(short + "/alex");
  assert.match(player, icon);
  assert.equal((await prompt.text()).match(icon)?.[1], player.match(icon)[1]);
  assert.match(prompt.headers.get("content-security-policy"), /img-src data:/);
});

test("discovery endpoints list just the public homepage without changing bot policy", async()=>{
  const before = assetCalls.length;
  for (const method of ["GET","HEAD"]) {
    for (const file of ["robots.txt","sitemap.xml"]) {
      const response = await worker.fetch(new Request(primary+"/"+file+"?u=alex",{method}),{ASSETS});
      assert.equal(response.status,200);
      const xml = file==="sitemap.xml";
      assert.match(response.headers.get("content-type"),xml ? /application\/xml/ : /text\/plain/);
      if (method==="HEAD") assert.equal(response.body,null);
      else if (xml) {
        const body = await response.text();
        assert.deepEqual([...body.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),[primary+"/"]);
        assert.doesNotMatch(body,/alex|private|mydiff/);
      } else assert.equal(await response.text(),"Sitemap: "+primary+"/sitemap.xml\n");
      assert.equal((await serve(short+"/"+file)).status,404);
    }
  }
  assert.equal(assetCalls.length,before);
});

test("only homepage URLs without handles are indexable HTML", async()=>{
  for (const method of ["GET","HEAD"]) {
    for (const query of ["","?utm_source=linkedin","?u=alex","?%75=alex&y=2026","?duet=Sam"]) {
      const response = await worker.fetch(new Request(primary+"/"+query,{method}),{ASSETS});
      assert.equal(response.headers.get("x-robots-tag"),query.includes("alex")||query.includes("Sam")?"noindex":null);
      assert.equal(assetCalls.at(-1),primary+"/");
    }
    for (const url of [primary+"/share/speedrunner/",short+"/alex",short+"/alex/2026"]) {
      const response = await worker.fetch(new Request(url,{method}),{ASSETS});
      assert.equal(response.headers.get("x-robots-tag"),"noindex");
    }
  }
});

test("HTML stays unmodified on public and short-link hosts", async()=>{
  for (const method of ["GET", "HEAD"]) {
    for (const url of [primary+"/", primary+"/share/speedrunner/", short+"/Alex", short+"/Alex/2026/speedrunner"]) {
      const response = await worker.fetch(new Request(url,{method}),{ASSETS});
      assert.equal(response.status,200);
      const expected = url.startsWith(short) ? "no-store" : "no-cache";
      assert.equal(response.headers.get("cache-control"),expected+", no-transform");
      assert.equal(response.headers.get("referrer-policy"),"no-referrer");
      if (method==="HEAD") assert.equal(response.body,null);
    }
  }
});

test("bare handles make zero GitHub calls and the public link plays a fresh recap", async t=>{
  const browser=await chromium.launch();
  const page=await testPage(t, browser, {viewport:{width:375,height:800}});
  page.setDefaultTimeout(7000);
  const pages = "https://nimbleengineer21.github.io/year-end-diff/";
  const github=[],errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.hostname==="api.github.com"){
      github.push(u.href);
      const pr={id:123,created_at:"2026-05-07T01:00:00Z",user:{login:"Alex"},pull_request:{merged_at:"2026-05-07T01:00:37Z"}};
      return route.fulfill({json:u.pathname==="/users/alex"?{type:"User",login:"Alex"}:
        u.pathname==="/search/commits"?{items:[]}:{total_count:1,items:[pr]}});
    }
    const r=await serve(u.href.startsWith(pages) ? primary + "/" : u.href);
    await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
  });
  await page.goto(short+"/Alex");
  assert.equal(page.url(),short+"/Alex");
  assert.deepEqual(github,[]);
  assert.equal(await page.locator("#open").getAttribute("href"),primary+"/?u=alex&y=2026");
  await page.locator("#open").click();
  await page.locator("#replay-public").waitFor();
  const shared=await page.locator("#post-preview").getAttribute("href");
  assert.equal(shared,short+"/Alex/2026/speedrunner");
  const n=github.length;
  await page.goto(shared);
  await page.locator("#replay-public").waitFor();
  assert.ok(github.length>n);
  assert.equal(page.url(),primary+"/?u=alex&y=2026");
  await page.locator("#make-yours").click();
  assert.equal(page.url(),primary+"/");
  const robots=page.locator('meta[name="robots"]');
  assert.equal(await robots.count(),0);
  await page.goto(pages+"?u=alex&y=2026");
  await page.locator("#replay-public").waitFor();
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"),primary+"/");
  assert.equal(await robots.getAttribute("content"),"noindex");
  assert.equal(await page.locator("#post-preview").getAttribute("href"),shared);
  await page.locator("#make-yours").click();
  assert.equal(await robots.count(),0);
  await page.goBack();
  await page.locator("#replay-public").waitFor();
  assert.equal(await robots.getAttribute("content"),"noindex");
  await page.goto(pages+"?u=invalid%2Fusername");
  assert.equal(await robots.getAttribute("content"),"noindex");
  assert.deepEqual(errors,[]);
});
