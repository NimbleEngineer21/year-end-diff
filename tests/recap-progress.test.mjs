import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {testPage} from "./browser-coverage.mjs";
import {render} from "../apps/private-recap/page.generated.mjs";

const {chromium, webkit} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.YID_WEBKIT === "1" ? webkit : chromium;
const decks = process.env.YID_FIXTURE_DIR || "output/decks";
const site = "https://recap.test/";
async function open(t, width, reducedMotion="no-preference") {
  const page = await testPage(t, await engine.launch(), {viewport:{width,height:790},reducedMotion});
  page.setDefaultTimeout(6500);
  return page;
}
function gate(t) {
  const {promise,resolve} = Promise.withResolvers();
  t.after(resolve);
  return {wait:promise, release:resolve};
}

test("work and organization lookups offer the available routes without sharing a managed handle", async t => {
  const page = await open(t, 375);
  const requests = [];
  await page.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.hostname === "recap.test") return route.fulfill({contentType:"text/html",
      path:path.join(decks,u.pathname==="/local"?"site.html":"site-analytics.html")});
    requests.push(u.pathname);
    if (u.pathname==="/users/team") return route.fulfill({json:{login:"team",type:"Organization"}});
    return route.abort();
  });
  await page.addInitScript(()=>Object.defineProperty(navigator,"globalPrivacyControl",{get:()=>true}));
  await page.goto(site);
  const status = page.locator("#public-status");
  await page.fill("#github-username","member_work");
  await page.click("#create-card");
  assert.match(await status.innerText(),/Include private repos.*GitHub App.*run locally/);
  assert.equal(await page.locator(".private-option a").getAttribute("href"),"https://private.example.test/");
  assert.match(await page.locator("#public-entry .project-link").getAttribute("href"),/#run-locally$/);
  assert.match(await status.getByRole("link",{name:"run locally"}).getAttribute("href"),/#run-locally$/);
  assert.deepEqual(requests,[]);
  await page.fill("#github-username","team");
  assert.equal(await status.innerText(),"");
  await page.click("#create-card");
  await status.filter({hasText:"organization"}).waitFor();
  assert.match(await status.innerText(),/personal GitHub username.*Include private repos.*run locally/);
  assert.deepEqual(requests,["/users/team"]);
  assert.ok(await page.isEnabled("#create-card"));
  await page.goto(site+"local");
  await page.fill("#github-username","member_work");
  await page.click("#create-card");
  assert.match(await status.innerText(),/Run locally/);
  assert.doesNotMatch(await status.innerText(),/Include private repos/);
});

test("public searches show real progress, block repeat submissions and clean up", async t => {
  const page = await open(t, 320);
  const profile = gate(t), next = gate(t);
  let users = 0;
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.hostname==="recap.test") return route.fulfill({path:path.join(decks,"site.html"),contentType:"text/html"});
    if (u.pathname==="/users/fox") {
      users++;
      await profile.wait;
      return route.fulfill({json:{login:"fox",type:"User",public_repos:1}});
    }
    if (u.pathname==="/search/commits") {
      const second = u.searchParams.has("page");
      if (second) await next.wait;
      return route.fulfill({json:{items:Array.from({length:second?1:100},()=>({})),total_count:101}});
    }
    return route.fulfill({json:{items:[],total_count:0}});
  });
  await page.goto(site);
  await page.fill("#github-username","fox");
  await page.press("#github-username","Enter");
  const status = page.locator("#public-status");
  await status.filter({hasText:"Checking GitHub"}).waitFor();
  assert.ok(await page.isDisabled("#create-card"));
  await page.evaluate(()=>document.querySelector("#public-form").requestSubmit());
  await status.locator(".elapsed").filter({hasText:/\ds/}).waitFor();
  assert.equal(users,1);
  assert.equal(await status.evaluate(e=>getComputedStyle(e,"::before").animationName),"commit-trail");
  profile.release();
  await status.filter({hasText:"100 of 101"}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  next.release();
  await page.locator("#public-actions").waitFor();
  assert.equal(await status.textContent(),"");
  assert.ok(await page.isEnabled("#create-card"));
});

test("private collection removes setup instructions and recovers after errors with reduced motion", async t => {
  const page = await open(t, 390, "reduce");
  const recap = gate(t), start = gate(t);
  let starts = 0;
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.pathname==="/api/recap") {
      await recap.wait;
      return route.fulfill({status:502,json:{error:"timeout"}});
    }
    if (u.pathname==="/start") {
      starts++;
      await start.wait;
      return route.fulfill({status:502,json:{}});
    }
    return route.fulfill({contentType:"text/html",body:render("fixture")});
  });
  await page.goto(site+"callback?code=fixture&state=fixture");
  const status=page.locator("#gate-status");
  await status.filter({hasText:"Collecting history"}).waitFor();
  assert.doesNotMatch(await page.locator("#private-entry").innerText(),/Step 1/);
  assert.ok(await page.isHidden("#gate-actions"));
  assert.equal(await status.evaluate(e=>getComputedStyle(e,"::before").animationName),"none");
  assert.equal(await page.url(),site);
  recap.release();
  await status.filter({hasText:"too long"}).waitFor();
  assert.equal(await page.locator(".elapsed").count(),0);
  await page.check("#insights");
  await page.click("#sign-in");
  await page.evaluate(()=>document.querySelector("#sign-in").click());
  assert.equal(await page.locator("#sign-in").getAttribute("aria-disabled"),"true");
  assert.ok(await page.isDisabled("#change-repos"));
  start.release();
  await status.filter({hasText:"didn’t complete sign-in"}).waitFor();
  assert.equal(starts,1);
  assert.ok(await page.isEnabled("#sign-in"));
  assert.ok(await page.isEnabled("#change-repos"));
  assert.equal(await page.locator(".collecting").count(),0);
});
