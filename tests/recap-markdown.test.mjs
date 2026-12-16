import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {pathToFileURL} from "node:url";
import {testPage} from "./browser-coverage.mjs";
import {render, story} from "../apps/private-recap/page.generated.mjs";

const {chromium, webkit} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.YID_WEBKIT === "1" ? webkit : chromium;
const fixture = name => path.resolve(process.env.YID_FIXTURE_DIR || "output/decks", name + ".html");

async function open(t, options) {
  const page = await testPage(t, await engine.launch(), options);
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, "clipboard", {value: {writeText: async text => {
      if (window.copyDenied) throw new DOMException("Permission denied", "NotAllowedError");
      window.copies.push(text);
    }}});
  });
  return page;
}

test("Markdown review works offline by keyboard and escapes untrusted card text", async t => {
  const page = await open(t);
  await page.goto(pathToFileURL(fixture("catalog")).href);
  const preview = page.getByRole("textbox", {name:"Recap Markdown"});
  const button = page.getByRole("button", {name:"Copy as Markdown"});
  await page.locator("#file-options summary").press("Enter");
  await button.focus();
  await page.keyboard.press("Enter");
  const text = await preview.inputValue();
  assert.match(text, /^# Year-End Diff · 2026\n\nSample data\./);
  assert.match(text, /Blue light on the keys/);
  assert.match(text, /Answer — \d+/);
  assert.match(text, /Jan \d+ · Feb \d+/);
  assert.equal(text.match(/^## /gm).length, Number(await page.locator("#counter").getAttribute("data-total")));
  assert.equal(await page.evaluate(() => document.activeElement.id), "markdown-preview");
  assert.deepEqual(await page.evaluate(() => window.copies), []);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.deepEqual(await page.evaluate(() => window.copies), [text]);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector("#markdown-preview").value === "");
  assert.equal(await page.evaluate(() => document.activeElement.id), "copy-markdown");

  await page.goto(pathToFileURL(fixture("xss")).href);
  await page.evaluate(() => {
    cards[0].quip = "![x](https://example.invalid)\n# extra @mention\u202e";
    cards[0].body = "raw message";
  });
  await page.click("#file-options summary");
  await button.click();
  const escaped = await preview.inputValue();
  assert.match(escaped, /&lt;script&gt;/);
  assert.doesNotMatch(escaped, /<img|<script|!\[|https:|\n# extra|@mention|\u202e|raw message/);
  assert.equal(await page.evaluate(() => window.fixtureExecuted), undefined);
});

test("a mobile recap previews only the active mix, with manual copy if clipboard access fails", async t => {
  const page = await open(t, {viewport:{width:320,height:640}, hasTouch:true, isMobile:true});
  await page.goto(pathToFileURL(fixture("site")).href);
  await page.evaluate(() => {
    window.copyDenied = true;
    document.querySelector(".web-demo").classList.add("showing-public");
    publicRecap = {year:2026,login:"fox",cut:true,partial:true,original:[{title:"omitted card"}]};
    const fact = {id:"comeback",layout:"metric",value:102,unit:"Days between PRs",dates:["Jan 1","Apr 13"]};
    setStory([{id:"public",layout:"share",title:"The Comeback Kid",focus:fact,
      items:[["PRs opened",42]],theme:3,motif:5}],0);
  });
  await page.tap("#file-options summary");
  await page.tap("#copy-markdown");
  const dialog = page.locator("#markdown-review");
  assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth));
  const text = await page.locator("#markdown-preview").inputValue();
  assert.match(text, /Selected highlights.*incomplete/);
  assert.match(text, /102 Days between PRs\n- Jan 1 to Apr 13/);
  assert.doesNotMatch(text, /omitted card|Sample data/);
  await page.tap("#markdown-confirm");
  await dialog.getByText(/Text selected/).waitFor();
  assert.ok(await page.locator("#markdown-preview").evaluate(p => p.selectionStart === 0 && p.selectionEnd === p.value.length));
  await dialog.getByRole("button",{name:"Close"}).tap();
  await dialog.waitFor({state:"hidden"});
});

test("signed-in Markdown requires confirmation and excludes account, repository and callback metadata", async t => {
  const page = await open(t);
  const cards = story({year:2026,opened:9,merged:5,sample:[]});
  const urls = [];
  await page.route("**/*", route => {
    const u = new URL(route.request().url());
    urls.push(u.origin + u.pathname);
    if (u.pathname === "/api/recap") return route.fulfill({json:{cards,year:2026,opened:9,repositories:2,
      privateRepositories:1,installations:1,login:"secret-viewer",raw:"hidden/secret-repo"}});
    return route.fulfill({body:render("fixture"),contentType:"text/html"});
  });
  await page.goto("https://private.test/callback?code=private-code&state=private-state");
  await page.click("#file-options summary");
  await page.click("#copy-markdown");
  assert.match(await page.locator("#markdown-help").innerText(), /Names are hidden/);
  const value = await page.locator("#markdown-preview").inputValue();
  assert.match(value, /PRs opened — 9/);
  assert.doesNotMatch(value, /secret|private-code|private-state|https:|@/);
  assert.deepEqual(await page.evaluate(() => window.copies), []);
  await page.click("#markdown-confirm");
  assert.deepEqual(await page.evaluate(() => window.copies), [value]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(await page.locator("#markdown-preview").inputValue(), "");
  assert.deepEqual(urls, ["https://private.test/callback","https://private.test/api/recap"]);
});
