import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {pathToFileURL} from "node:url";
import {testPage} from "./browser-coverage.mjs";
import {render, story} from "../apps/private-recap/page.generated.mjs";

const {chromium, webkit} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.YID_WEBKIT === "1" ? webkit : chromium;
const fixture = name => path.resolve(process.env.YID_FIXTURE_DIR || "output/decks", name+".html");
const button = (page,name) => page.getByRole("button", {name, exact:true});

async function open(t) {
  const page = await testPage(t,await engine.launch(),{reducedMotion:"reduce"});
  page.setDefaultTimeout(6500);
  return page;
}

test("the text index pauses playback, supports keyboard navigation and keeps untrusted data inert", async t=>{
  const page = await open(t);
  const dialog = page.getByRole("dialog",{name:"2026 in text"});
  const view = button(page,"View as text");
  await page.goto(pathToFileURL(fixture("demo")).href);
  await button(page,"Autoplay").click();
  await view.focus();
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  const count = Number(await page.locator("#counter").getAttribute("data-total"));
  assert.equal(await dialog.getByRole("listitem").count(),count);
  assert.equal(await dialog.getByRole("heading",{level:3}).count(),count);
  assert.match(await dialog.innerText(),/Blue light on the keys/);
  assert.equal(await page.locator("#autoplay").getAttribute("aria-pressed"),"false");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#counter").textContent(),"1 / "+count);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.equal(await page.locator("#text-cards").textContent(),"");
  assert.equal(await page.evaluate(()=>document.activeElement.id),"view-text");
  await view.click();
  const jump = dialog.getByRole("button",{name:/Open card .*When you hit commit/});
  await jump.focus();
  await page.keyboard.press("Enter");
  await dialog.waitFor({state:"hidden"});
  assert.equal(await page.evaluate(()=>document.activeElement.id),"deck-player");
  assert.match(await page.locator("#counter").getAttribute("aria-label"),/of \d+\. When you hit commit/);
  const description = await page.locator("#stage svg").getAttribute("aria-label");
  assert.match(description,/Hour \d+ had \d+ commits/);
  assert.doesNotMatch(description,/openings/);
  await view.click();
  await dialog.getByRole("button",{name:/Open card .*A year in three lines/}).click();
  assert.match(await page.locator("#stage svg").getAttribute("aria-label"),/Blue light on the keys/);
  for (const name of ["long","xss"]) {
    await page.goto(pathToFileURL(fixture(name)).href);
    await view.click();
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:840});
      assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().right<=innerWidth));
    }
    assert.equal(await dialog.locator("script,img").count(),0);
    assert.equal(await page.evaluate(()=>window.fixtureExecuted),undefined);
    await button(dialog,"Close").click();
  }
});

test("the public transcript keeps partial coverage and does not register extra card views", async t=>{
  const page = await open(t);
  const events = [];
  await page.route("**/*", route=>{
    const req = route.request(), u = new URL(req.url());
    if (u.hostname==="recap.test") return route.fulfill({path:fixture("site-analytics"),contentType:"text/html"});
    if (u.hostname.endsWith(".posthog.com")) {
      if (req.method()==="POST") events.push(req.postDataJSON().event);
      return route.fulfill({json:{},headers:{"access-control-allow-origin":"*", "access-control-allow-headers":"*"}});
    }
    if (u.hostname!=="api.github.com") return route.abort();
    const user = {login:"fox",type:"User"};
    if (u.pathname==="/users/fox") return route.fulfill({json:user});
    if (u.pathname==="/search/commits") return route.fulfill({status:429,json:{}});
    const items = [{id:1,user,created_at:"2026-05-08T10:00:00Z",body:"Secret fixture text"}];
    return route.fulfill({json:{total_count:items.length,items}});
  });
  await page.goto("https://recap.test/?u=fox&y=2026");
  await page.locator("#public-actions").waitFor();
  const counter = page.locator("#counter");
  const position = await counter.textContent();
  await button(page,"View as text").click();
  const dialog = page.getByRole("dialog",{name:"2026 in text"});
  assert.equal(await dialog.getByRole("link",{name:/@fox/}).getAttribute("href"),"https://github.com/fox");
  assert.match(await dialog.innerText(),/limited|partial|incomplete/i);
  assert.doesNotMatch(await dialog.innerText(),/Secret fixture text|Blue light on the keys/);
  await button(dialog,"Close").click();
  assert.equal(await counter.textContent(),position);
  assert.equal(events.filter(name=>name==="recap card viewed").length,1);
  await button(page,"Make yours").click();
  assert.equal(await page.locator("#text-context").textContent(),"");
});

test("the private transcript exposes only the masked deck and is discarded on page hide", async t=>{
  const page = await open(t);
  const cards = story({year:2026,opened:8,merged:6,sample:[]});
  const external = [];
  await page.route("**/*",route=>{
    const u = new URL(route.request().url());
    if (u.hostname!=="private.test") {
      external.push(u.hostname);
      return route.abort();
    }
    if (u.pathname==="/api/recap") return route.fulfill({json:{
      cards,opened:8,year:2026,repositories:2,privateRepositories:1,installations:1,sampled:0
    }});
    return route.fulfill({body:render("fixture"),contentType:"text/html"});
  });
  await page.goto("https://private.test/callback?code=hidden-code&state=hidden-state");
  await button(page,"View as text").click();
  const dialog = page.getByRole("dialog",{name:"2026 in text"});
  assert.equal(await dialog.getByRole("listitem").count(),cards.length);
  assert.match(await dialog.innerText(),/8/);
  assert.doesNotMatch(await dialog.innerText(),/hidden-code|hidden-state|@/);
  assert.equal(await dialog.getByRole("link").count(),0);
  await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  assert.equal(await page.locator("#text-cards").textContent(),"");
  assert.equal(await page.locator("#text-context").textContent(),"");
  assert.deepEqual(external,[]);
});
