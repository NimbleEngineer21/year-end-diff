import {testPage} from "./browser-coverage.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const fixture = path.resolve(process.env.YID_FIXTURE_DIR || "output/decks", "site-analytics.html");
const base = "https://recap.test/";

test("public analytics keep campaign tags, share results and duet errors anonymous", async t => {
  const browser = await chromium.launch();
  const page = await testPage(t, browser);
  const faults = [];
  page.on("pageerror", error => faults.push(error.message));
  await page.route("**/*", route => route.request().url().startsWith(base)
    ? route.fulfill({path: fixture, contentType: "text/html"}) : route.abort());

  await page.addInitScript(() => {
    window.events = [];
    window.fetch = async (url, options) => {
      if (url === "https://eu.i.posthog.com/i/v0/e/") {
        window.events.push(JSON.parse(options.body));
        return Response.json({});
      }
      const {pathname} = new URL(url);
      if (pathname === "/users/test-author") return Response.json({login: "test-author", type: "User"});
      if (pathname === "/search/issues") return Response.json({
        total_count: 1, items: [{user: {login: "test-author"}, number: 1,
          repository_url: "https://api.github.com/repos/test-author/test-project", created_at: "2026-11-01T14:00:00Z"}]
      });
      throw new TypeError("test-error with private URL " + url);
    };
    Object.defineProperties(navigator, {
      clipboard: {value: {writeText: async value => { window.pasted = value; }}},
      canShare: {value: () => true},
      share: {value: async () => { throw new DOMException("test-error", "AbortError"); }}
    });
    document.addEventListener("click", event => {
      if (event.target.closest("a")) event.preventDefault();
    });
  });

  await page.goto(base + "?utm_source=linkedin&utm_campaign=test-campaign");
  async function checkGuide(section) {
    const guide = page.locator(section).getByRole("link", {name: "Run locally with your own tools"});
    assert.equal(await guide.getAttribute("href"), "https://github.com/NimbleEngineer21/year-end-diff#run-locally");
    assert.equal(await guide.getAttribute("target"), "_blank");
    assert.match(await guide.getAttribute("rel"), /noreferrer/);
    await guide.click();
  }
  await checkGuide("#public-entry");
  await page.locator("#github-username").fill("test-author");
  await page.locator("#create-card").click();
  await checkGuide("#public-actions");
  assert.equal(await page.evaluate(() => window.events.filter(e => e.event === "project link clicked").length), 2);
  await page.click("#extras summary");
  await page.locator("#public-duet").click();
  await page.locator("#public-duet-status").getByText(/Couldn’t verify/).waitFor();
  await page.locator("#share").click();
  await page.locator("#share-public").click();
  const recapURL = base + "?u=test-author&y=2026";
  assert.equal(await page.locator("#post-preview").getAttribute("href"), recapURL);
  assert.ok(await page.locator("#composer").isVisible());
  assert.ok(await page.locator("#share-facebook").isHidden());
  await page.click("#networks summary");
  await page.click("#native-link");
  const draft = page.locator("#post-text");
  assert.match(await draft.inputValue(), /2026 GitHub story/);
  const caption = "test-draft & 100% + new #ideas ✨";
  await draft.fill(caption);
  const before = await page.locator("#counter").textContent();
  await draft.press("ArrowLeft");
  assert.equal(await page.locator("#counter").textContent(), before);
  const targets = {
    linkedin: ["www.linkedin.com", "/sharing/share-offsite/", "url"],
    facebook: ["www.facebook.com", "/sharer/sharer.php", "u"],
    x: ["x.com", "/intent/tweet", "url"],
    threads: ["www.threads.com", "/intent/post", "url"],
    bluesky: ["bsky.app", "/intent/compose", "text"],
    mastodon: ["share.joinmastodon.org", "/", "text"]
  };
  for (const [network, [host, pathname, field]] of Object.entries(targets)) {
    const link = page.locator("#share-" + network);
    const url = new URL(await link.getAttribute("href"));
    assert.equal(url.origin, "https://" + host);
    assert.equal(url.pathname, pathname);
    const params = network === "mastodon" ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
    assert.equal(params.get(field).split("\n").at(-1), recapURL);
    assert.doesNotMatch(url.href, /utm_|test-campaign|%40/);
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
    assert.equal(await link.getAttribute("target"), "_blank");
    if (["linkedin", "facebook"].includes(network)) {
      assert.equal(params.has("text"), false);
      await page.evaluate(() => { window.pasted = ""; });
      await link.click();
      assert.equal(await page.evaluate(() => window.pasted), caption);
    } else {
      assert.equal(params.get("text").split("\n")[0], caption);
      await link.click();
    }
  }
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "share-public");
  await page.locator("#coffee-support a").click();
  assert.equal(await page.locator("#public-link").inputValue(), base + "?u=test-author&y=2026");
  const events = await page.evaluate(() => window.events);
  assert.ok(events.every(({properties}) => properties.source === "linkedin"));
  assert.doesNotMatch(JSON.stringify(events), /test-|https?:|@/);
  const props = name => events.find(({event}) => event === name).properties;
  assert.equal(props("share link result").outcome, "cancelled");
  assert.deepEqual(events.filter(e => e.event === "share link result" && e.properties.outcome === "social")
    .map(e => e.properties.network), Object.keys(targets));
  assert.equal(props("review duet requested").trigger, "manual");
  assert.equal(props("review duet result").reason, "network");
  assert.equal(props("support clicked").entry, "created");
  assert.equal(props("project link clicked").source, "linkedin");

  const untagged = base + "?u=test-author&y=2026&utm_source=test-author";
  await page.goto(untagged);
  await page.locator("#share-public").waitFor();
  const shared = await page.evaluate(() => window.events);
  assert.ok(shared.some(({event}) => event === "recap ready"));
  assert.ok(shared.every(({properties}) => !("source" in properties)));
  assert.doesNotMatch(JSON.stringify(shared), /test-|https?:|@/);

  await page.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", {value: "1"}));
  await page.goto(untagged + "&utm_campaign=ignored");
  await page.locator("#share-public").click();
  await page.click("#composer .sheet-title button");
  const coffee = page.locator("#coffee-support a");
  assert.equal(await coffee.isVisible(), false);
  await page.locator("#replay-public").click();
  assert.equal(await coffee.isVisible(), false);
  while (!await page.locator("#next").isDisabled()) await page.locator("#next").click();
  assert.ok(await coffee.isVisible(), "Support works with tracking disabled");
  await page.locator("#prev").click();
  assert.equal(await coffee.isVisible(), false);
  await page.locator("#make-yours").click();
  assert.equal(await coffee.isVisible(), false);
  assert.deepEqual(await page.evaluate(() => window.events), []);
  assert.deepEqual(faults, []);
});

test("phone visitors can recover from invalid links and share without clipboard permission", async t => {
  const browser = await chromium.launch();
  const page = await testPage(t, browser, {viewport:{width:360,height:740}, hasTouch:true});
  page.setDefaultTimeout(5000);
  const requests = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator,"clipboard",{value:undefined});
    Object.defineProperty(navigator,"share",{value:undefined});
  });
  await page.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.href.startsWith(base)) return route.fulfill({path:fixture,contentType:"text/html"});
    if (u.hostname !== "api.github.com") return route.abort();
    requests.push(u.pathname);
    if (u.pathname==="/users/team") return route.fulfill({json:{login:"team",type:"Organization"}});
    if (u.pathname.startsWith("/users/")) return route.fulfill({json:{login:"solo",type:"User",public_repos:3}});
    return route.fulfill({json:{total_count:0,items:[]}});
  });
  await page.goto(base+"?u=oops&y=2000");
  assert.match(await page.locator("#public-status").innerText(),/link is incomplete/);
  assert.deepEqual(requests,[]);
  await page.fill("#github-username","team");
  await page.press("#github-username","Enter");
  await page.getByText(/Enter a personal GitHub username/).waitFor();
  assert.deepEqual(requests,["/users/team"]);
  await page.fill("#github-username","solo");
  await page.press("#github-username","Enter");
  await page.locator("#public-actions").waitFor();
  assert.match(await page.locator("#stage svg").getAttribute("aria-label"),/3 Public repos currently/);
  for (const width of [320,375,759,760,820,1280]) {
    await page.setViewportSize({width,height:800});
    await page.waitForSelector(width < 760 ? "#deck-player #public-actions" : "#public-result-intro #public-actions");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.equal(await page.locator("#share-public").count(),1);
  }
  await page.click("#share-public");
  await page.click("#copy-link");
  await page.getByText(/Copy the selected link/).waitFor();
  const selected = () => page.evaluate(() => {
    const field = document.activeElement;
    return field.value.slice(field.selectionStart,field.selectionEnd);
  });
  assert.equal(await selected(),base+"?u=solo&y=2026");
  await page.keyboard.press("Escape");
  await page.click("#share");
  assert.match(await page.locator("#stage svg").textContent(), /No public PR openings/);
  await page.click("#share-public");
  await page.fill("#post-text","My edited caption");
  await page.click("#copy-caption");
  await page.getByText(/Copy the selected caption/).waitFor();
  assert.equal(await selected(),"My edited caption");
  await page.keyboard.press("Escape");
  await page.click("#make-yours");
  assert.equal(await page.locator("#github-username").inputValue(),"");
  assert.equal(await page.locator("#public-actions").isVisible(),false);
});
