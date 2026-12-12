import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const fixture = path.resolve(process.env.YID_FIXTURE_DIR || "output/decks", "site-analytics.html");
const base = "https://recap.test/";

test("public analytics keep campaign tags, share results and duet errors anonymous", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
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
      canShare: {value: () => true},
      share: {value: async () => { throw new DOMException("test-error", "AbortError"); }}
    });
    document.addEventListener("click", event => {
      if (event.target.closest("a")) event.preventDefault();
    });
  });

  await page.goto(base + "?utm_source=linkedin&utm_campaign=test-campaign");
  await page.locator("#public-entry .intro-actions a").click();
  await page.locator("#github-username").fill("test-author");
  await page.locator("#create-card").click();
  await page.locator("#public-duet").click();
  await page.locator("#public-duet-status").getByText(/Couldn’t verify/).waitFor();
  await page.locator("#share").click();
  await page.locator("#share-public").click();
  await page.locator("#coffee-support a").click();
  assert.equal(await page.locator("#public-link").inputValue(), base + "?u=test-author&y=2026");
  const events = await page.evaluate(() => window.events);
  assert.ok(events.every(({properties}) => properties.source === "linkedin"));
  assert.doesNotMatch(JSON.stringify(events), /test-|https?:|@/);
  const props = name => events.find(({event}) => event === name).properties;
  assert.equal(props("share link result").outcome, "cancelled");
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
  await page.locator("#make-yours").click();
  assert.deepEqual(await page.evaluate(() => window.events), []);
  assert.deepEqual(faults, []);
});
