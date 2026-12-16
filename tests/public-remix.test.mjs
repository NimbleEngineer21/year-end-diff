import {testPage} from "./browser-coverage.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const fixture = path.resolve(process.env.YID_FIXTURE_DIR || "output/decks", "site-analytics.html");
const base = "https://recap.test/";
const full = base + "?u=skywalker&y=2026";
const cut = full + "&cut=months.repos.merged";

test("an optional local edit can be replayed without AI and cannot change the facts", async t => {
  const browser = await chromium.launch();
  const page = await testPage(t, browser, {reducedMotion: "reduce"});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => route.request().url().startsWith(base)
    ? route.fulfill({path: fixture, contentType: "text/html"}) : route.abort());
  await page.addInitScript(() => {
    window.requests = [];
    window.events = [];
    window.prompts = [];
    window.destroyed = 0;
    window.created = 0;
    window.fetch = async (url, options) => {
      if (url === "https://eu.i.posthog.com/i/v0/e/") {
        window.events.push(JSON.parse(options.body));
        return Response.json({});
      }
      window.requests.push(url);
      if (new URL(url).pathname === "/search/commits") return Response.json({items: []});
      if (url.endsWith("/users/skywalker")) return Response.json({login: "Skywalker", type: "User"});
      const q = new URL(url).searchParams.get("q");
      if (q.includes("is:merged")) return Response.json({items: [{}], total_count: 7});
      return Response.json({total_count: 5, items: ["04-22","04-15","03-11","03-05","03-01"].map(date => ({
        repository_url: "https://api.github.com/repos/skywalker/private-label",
        created_at: "2026-" + date + "T10:00:00Z"
      }))});
    };
    Object.defineProperty(navigator, "clipboard", {value: {writeText: async url => { window.copied = url; }}});
    Object.defineProperty(window, "LanguageModel", {value: location.search ? undefined : {
      availability: async () => "downloadable",
      async create({monitor, signal}) {
        window.created++;
        monitor({addEventListener: (_, fn) => fn({loaded: 1})});
        if (window.slowSetup) await new Promise((resolve, reject) => {
          window.ready = resolve;
          signal.addEventListener("abort", () => reject(signal.reason));
        });
        return {
          async prompt(input, {responseConstraint}) {
            window.prompts.push({input, responseConstraint});
            if (window.stall) return new Promise((_, reject) =>
              signal.addEventListener("abort", () => reject(signal.reason)));
            return JSON.stringify(window.picks);
          },
          destroy() { window.destroyed++; }
        };
      }
    }});
  });
  await page.goto(base);
  await page.locator("#github-username").fill("skywalker");
  await page.locator("#create-card").click();
  await page.click("#extras summary");
  const remix = page.locator("#remix");
  await remix.waitFor();
  assert.match(await remix.textContent(), /Download model/);
  assert.equal(await page.evaluate(() => window.created), 0);
  const count = await page.locator("#counter").getAttribute("data-total");
  assert.ok(Number(count) > 4);
  assert.equal(await page.evaluate(() => cards.some(c => c.id === "opened")), false);
  assert.equal(await page.locator("#stage svg").getAttribute("data-card"), "repos");
  await page.locator("#next").click();
  await page.getByRole("group", {name: "Quiz answers"}).getByText("Wednesday").click();
  assert.match(await page.locator('[data-result="correct"]').textContent(), /Wednesday/);
  await page.locator("#next").click();
  await page.locator("#next").click();
  assert.match(await page.locator("#stage svg").getAttribute("aria-label"), /Hour 10 had 5 openings/);
  assert.equal(await page.locator("#stage .story-column").first().evaluate(el => getComputedStyle(el).animationName), "none");
  assert.equal(await page.locator("#stage .story-column").count(), 24);
  assert.equal(await page.locator('#stage .story-column[fill="#ffe0ad"]').count(), 1);
  if (process.env.YID_SCREENSHOTS) {
    await page.locator("#share").click();
    await page.screenshot({path: "output/public-desktop.png", fullPage: true});
    await page.setViewportSize({width: 375, height: 812});
    await page.locator("#replay-public").click();
    await page.screenshot({path: "output/public-mobile.png", fullPage: true});
  }
  await page.evaluate(() => { window.picks = ["opened", "opened", "unknown"]; });
  await remix.click();
  await page.getByText(/Local AI couldn’t finish/).waitFor();
  assert.equal(page.url(), full);
  assert.equal(await page.locator("#counter").getAttribute("data-total"), count);
  await page.evaluate(() => { window.stall = true; });
  await remix.click();
  await page.getByRole("button", {name: "Cancel remix"}).click();
  await page.getByText("Remix cancelled.").waitFor();
  await page.click("#share-public");
  await page.locator("#post-text").fill("Preserve my edits");
  await page.keyboard.press("Escape");
  await page.clock.install();
  await page.evaluate(() => {
    window.stall = false;
    window.slowSetup = true;
    window.picks = [
      {id: "months", caption: "Even the calendar asked for a code review."},
      {id: "repos", caption: "Visit https://bad.example"},
      {id: "merged", caption: "Ranked #1 in the world!"}
    ];
  });
  await remix.click();
  await page.clock.fastForward(4 * 60_000);
  assert.match(await page.locator("#remix-status").textContent(), /Downloading.*99%/);
  await page.evaluate(() => window.ready());
  await page.getByRole("button", {name: "Play full recap"}).waitFor();
  assert.equal(await page.locator("#counter").textContent(), "1 / 4");
  await page.getByRole("img", {name: /rhythm/}).waitFor();
  assert.equal(await page.locator("#source").textContent(), "On-device AI");
  assert.match(await page.locator("#stage svg").getAttribute("aria-label"), /calendar asked/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(publicRecap.cards)), /bad.example|Ranked/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(publicRecap.original)), /calendar asked/);
  await page.locator("#share-public").click();
  await page.click("#copy-link");
  const result = await page.evaluate(() => ({
    copied, requests, events, prompts, destroyed, created
  }));
  assert.equal(result.copied, cut);
  assert.doesNotMatch(JSON.stringify(result.events), /calendar asked|bad.example|Ranked/);
  assert.equal(await page.locator("#post-text").inputValue(), "Preserve my edits");
  const facebookLink = async () => new URL(await page.locator("#share-facebook").getAttribute("href")).searchParams.get("u");
  assert.equal(await facebookLink(), cut);
  assert.equal(result.requests.length, 4);
  assert.equal(result.created, 3);
  assert.equal(result.destroyed, 3);
  assert.doesNotMatch(JSON.stringify([result.prompts, result.events]), /skywalker|private-label|https?:/i);
  assert.ok(result.events.some(e => e.event === "share link clicked" && e.properties.curation === "browser"));
  assert.ok(result.events.some(e => e.event === "browser curation" && e.properties.outcome === "ready"));
  await page.goto(cut);
  await page.locator("#stage [data-summary]").waitFor();
  assert.equal(await page.locator("#stage [data-evidence]").count(),0);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(publicRecap.cards)), /calendar asked/);
  await page.locator("#replay-public").click();
  await page.getByRole("img", {name: /rhythm/}).waitFor();
  assert.equal(await page.locator("#counter").textContent(), "1 / 4");
  await remix.click();
  assert.equal(page.url(), full);
  assert.equal(await facebookLink(), full);
  assert.equal(await page.locator("#counter").getAttribute("data-total"), count);
  assert.ok(await remix.isHidden());
  // The manual path works with no browser model and no signed-in app.
  await page.locator("#manual-copilot").click();
  const prompt = await page.locator("#handoff-prompt").inputValue();
  assert.match(prompt, /Candidates: .*"months"/);
  assert.doesNotMatch(prompt, /skywalker|private-label|https?:/i);
  assert.equal(await page.locator("#open-chat").getAttribute("href"), "https://github.com/copilot");
  await page.locator("#open-chat").evaluate(a => a.addEventListener("click", e => e.preventDefault()));
  await page.locator("#open-chat").click();
  assert.equal(await page.evaluate(() => window.copied), prompt);
  const reply = page.locator("#handoff-reply");
  await reply.fill('[{"id":"months","caption":"hi"}]');
  // Rotating a phone or resizing the browser must preserve the open modal.
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => document.querySelector("#deck-player #public-actions"));
  assert.ok(await page.locator("#handoff:modal").isVisible(), "lost modal on resize");
  assert.equal(await reply.inputValue(), '[{"id":"months","caption":"hi"}]');
  await page.locator("#apply-picks").click();
  await page.getByText(/Paste the full JSON/).waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#manual-copilot").click();
  assert.equal(await reply.inputValue(), "");
  const choices = [
    {id: "months", caption: "The calendar wants a raise."},
    {id: "repos", caption: "<script>bad</script>"},
    {id: "merged", caption: "A whole 9000 new PRs!"}
  ];
  await reply.fill("```json\n" + JSON.stringify(choices) + "\n```");
  await page.locator("#apply-picks").click();
  assert.equal(page.url(), cut);
  assert.equal(await page.locator("#source").textContent(), "Imported picks");
  assert.match(await page.locator("#stage svg").getAttribute("aria-label"), /wants a raise/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(publicRecap.cards)), /<script>|9000 new/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(events)), /wants a raise|skywalker|private-label|9000 new|Candidates:/i);
  await remix.click();
  assert.equal(page.url(), full);
  await page.goto(full + "&cut=public.fake.merged");
  await page.locator("#replay-public").waitFor();
  assert.equal(page.url(), full);
  assert.equal(await page.locator("#counter").getAttribute("data-total"), count);
  assert.deepEqual(errors, []);
});
