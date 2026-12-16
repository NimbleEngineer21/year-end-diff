import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {testPage} from "./browser-coverage.mjs";
import {render,story} from "../apps/private-recap/page.generated.mjs";

const {chromium, webkit} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
// WebKit can also run this matrix independently of the V8 coverage suite.
const engine = process.env.YID_WEBKIT === "1" ? webkit : chromium;
const directory = path.resolve(process.env.YID_FIXTURE_DIR || "output/decks");
const days = ["11-07","11-07","11-07","11-06","11-05","09-04","01-01"];
const items = days.map((day,i) => {
  const at = Date.parse("2026-"+day+"T03:00:00Z");
  return {id:i+1,number:i+1,created_at:new Date(at).toISOString(),user:{login:"fox",type:"User"},
    body:i<3?"":"Generated with Claude Code",repository_url:"https://api.github.com/repos/"+(i===3?"team/library":"fox/rocket"),
    pull_request:{merged_at:new Date(at+32000).toISOString()}};
});
const sample = items.map(pr => ({at:Date.parse(pr.created_at),seconds:32}));
const signed = story({year:2026,sample,opened:7,merged:6,credits:{counts:[4,2,1],scanned:[7,3,9],blank:3,overnight:3}});
const site = "https://recap.test/", privateSite = "https://private.test/";

async function serve(route) {
  const url = new URL(route.request().url());
  const json = json => route.fulfill({json});
  if (url.origin+"/" === site) {
    return route.fulfill(url.pathname.endsWith(".png")
      ? {path:path.join(directory,"social-preview.png"),contentType:"image/png"}
      : {path:path.join(directory,"site-analytics.html"),contentType:"text/html"});
  }
  if (url.origin+"/" === privateSite) {
    if (url.pathname==="/api/recap") return json({year:2026,repositories:4,privateRepositories:3,installations:2,
      cards:signed,opened:7,sampled:7,coverage:{partial:true,prFallback:true,commits:12,descriptions:7}});
    return route.fulfill({body:render("fixture"),contentType:"text/html"});
  }
  if (url.hostname!=="api.github.com") return route.abort();
  if (url.pathname==="/users/fox") return json({login:"fox",type:"User",public_repos:3});
  if (url.pathname==="/search/commits") return json({items:[],total_count:0});
  const data = url.searchParams.get("q")?.includes("is:merged") ? items.slice(1) : items;
  return json({items:data,total_count:data.length});
}

// Inspect each rendered card, including quiz controls that sit above the SVG.
async function checkDeck(page, name) {
  const issues = await page.evaluate(() => {
    const failures = [];
    cards.forEach((card,i)=>{
      show(i);
      const svg = document.querySelector("#stage svg");
      const box = svg.getBoundingClientRect();
      if (box.width < 260 || box.x < -1 || box.right > innerWidth+1 ||
          document.documentElement.scrollWidth > innerWidth) failures.push([card.id,"page width"]);
      for (const node of document.querySelectorAll("#quiz:not([hidden]) button, #stage svg text")) {
        const r = node.getBoundingClientRect();
        if (r.left<box.left-1 || r.right>box.right+1 || r.bottom>box.bottom+1 || r.top<box.top-1)
          failures.push([card.id,"outside card",node.textContent]);
        if (card.layout==="hist" && r.width && node.getAttribute("text-anchor")==="middle" &&
            Number(node.getAttribute("font-size"))*box.width/1080 < 12)
          failures.push([card.id,"tiny chart label",node.textContent]);
        if (card.layout==="share" && node.textContent.endsWith("…"))
          failures.push([card.id,"clipped total",node.textContent]);
      }
      if (card.id==="review_duet") {
        const arrows = [...svg.querySelectorAll('path[stroke-linejoin="round"]')];
        const values = [...svg.querySelectorAll('text[font-size="172"]')];
        if (arrows.length!==2 || values.length!==2 || arrows.some((arrow,j)=>{
          const a=arrow.getBoundingClientRect(), b=values[j].getBoundingClientRect();
          return a.left<b.right && a.right>b.left;
        })) failures.push([card.id,"arrow crossed count"]);
      }
    });
    return failures;
  });
  assert.deepEqual(issues,[],name);
}

for (const [width,height] of [[320,640],[390,844],[724,896],[768,1024],[1280,900]]) {
  test("public, signed and offline cards fit "+width+" × "+height, async t => {
    const page = await testPage(t,await engine.launch(),{viewport:{width,height},
      hasTouch:width<1000,isMobile:width<760,reducedMotion:"reduce"});
    page.setDefaultTimeout(7000);
    const activate = selector => width<1000 ? page.tap(selector) : page.click(selector);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    for (const fixture of ["catalog","charts","breakdowns","long","edge"]) {
      await page.goto(pathToFileURL(path.join(directory,fixture+".html")).href);
      await checkDeck(page,fixture);
    }
    await page.route("**/*",serve);
    await page.goto(site);
    const make = await page.locator("#create-card").boundingBox();
    assert.ok(make.y+make.height < height && make.y < (await page.locator(".private-option a").boundingBox()).y);
    assert.equal(await page.locator(".privacy-note[open]").count(),0);
    await activate(".privacy-note summary");
    assert.match(await page.locator(".privacy-note").innerText(),/anonymous analytics/);
    await activate(".privacy-note summary");
    await page.fill("#github-username","fox");
    await activate("#create-card");
    await page.locator("#public-actions").waitFor();
    assert.ok(await page.locator("#composer").isHidden());
    await checkDeck(page,"public");
    for (const selector of ["#source a", "#stage a[aria-label^='Public GitHub']"]) {
      const link = page.locator(selector);
      assert.equal(await link.textContent(),"Public GitHub");
      assert.equal(await link.getAttribute("href"),"https://github.com/fox");
      assert.equal(await link.getAttribute("rel"),"noopener noreferrer");
      await link.evaluate(el=>el.addEventListener("click",e=>e.preventDefault(),{once:true}));
      await activate(selector);
      assert.ok(await page.locator("#replay-public").isVisible(),"profile link moved the deck");
    }
    const gaps = await page.evaluate(()=>{
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      return [box("#stage").top-box("#progress").bottom,
        box(".controls").top-box("#stage").bottom, box("#public-actions").top-box(".controls").bottom];
    });
    assert.ok(gaps[0]>=13 && gaps[1]>=17 && (width>=760 || gaps[2]>=19), "card gaps "+gaps);
    const summary = page.locator("#stage svg");
    assert.match(await summary.getAttribute("aria-label"),/246 days between observed PRs.*Jan 1 to Sep 4/);
    assert.deepEqual(await summary.locator("[data-summary] text").allTextContents(),
      ["PRs opened","7","PRs merged","6","Outside repos","1"]);
    assert.equal(await summary.locator("[data-evidence]").count(),0);
    await activate("#share-public");
    assert.equal(await page.locator("#social-links a:visible").count(),1);
    await activate("#networks summary");
    assert.equal(await page.locator("#social-links a:visible").count(),6);
    await activate("#file-options summary");
    assert.ok(await page.locator("#download").isVisible());
    assert.ok(await page.locator("#composer").evaluate(d=>d.clientWidth>=d.scrollWidth));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await activate("#composer .sheet-title button");
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await activate("#replay-public");
    const replayCard = await page.locator("#stage").boundingBox();
    assert.ok(replayCard.y>=0 && replayCard.y+replayCard.height<=height,"replay clipped the card");
    assert.match(await page.locator("#counter").textContent(),/^1 \/ /);
    await activate("#stage");
    assert.match(await page.locator("#counter").textContent(),/^2 \/ /);
    await activate("#prev");
    assert.match(await page.locator("#counter").textContent(),/^1 \/ /);
    await page.goto(privateSite);
    assert.ok(await page.locator("#insights").isHidden());
    await activate("#returning");
    assert.equal(await page.isChecked("#insights"),false);
    assert.match(await page.locator(".insights").innerText(),/Check for AI credits[\s\S]*selected repos[\s\S]*public activity/);
    await page.goto(privateSite+"callback?code=fixture&state=fixture");
    await page.locator("#private-result").waitFor();
    assert.equal(await page.locator("#source a,#stage a").count(),0);
    assert.ok(await page.locator("#coverage-info summary").isVisible());
    assert.ok(await page.locator("#coverage").isHidden());
    const next = await page.locator("#next").boundingBox();
    if (height>=800) assert.ok(next.y+next.height<=height,"private paging below fold");
    await activate("#next");
    assert.match(await page.locator("#counter").textContent(),/^2 \/ /);
    await checkDeck(page,"signed");
    assert.match(await summary.getAttribute("aria-label"),/32 seconds from opening to merge/);
    assert.doesNotMatch(await summary.textContent(),/fox|rocket|Public GitHub/i);
    assert.match(await summary.getAttribute("aria-label"),/PRs from selected repos.*include public activity/);
    assert.deepEqual(await summary.locator("[data-summary] text").allTextContents(),
      ["PRs opened","7","PRs merged","6","Sampled commits","12"]);
    await activate("#coverage-info summary");
    await page.locator("#coverage").waitFor();
    await activate("#clear");
    await page.locator("#returning").waitFor();
    assert.equal(await page.locator("#stage svg").count(),0);
    assert.deepEqual(errors,[]);
  });
}
