// Chromium returns inline scripts as a single string per <script>. Match the
// actual source files so embedded deck data and test shims never enter coverage.
import {readFileSync, mkdirSync, writeFileSync, readdirSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const dir = process.env.YID_BROWSER_COVERAGE;
const files = ["deck.html","recap-markdown.js","public-recap.js","public-preview.js","public-story.js",
  "public-variety.js","public-remix.js","credits.js"].map(name => "skills/year-in-diff/assets/"+name);
files.push("apps/private-recap/client.js");

function sources() {
  return files.map(file => {
    let code = readFileSync(file,"utf8").replaceAll("\r\n","\n");
    const script = file.endsWith(".html") && code.match(/<script>([\s\S]+?)<\/script>/);
    const start = script ? code.slice(0,script.index).split("\n").length : 1;
    // Markdown is appended to the renderer script and measured independently.
    return {file, code:(script ? script[1].replace("@@RECAP_MARKDOWN@@", "") : code).trimEnd(), start};
  });
}

export async function openPage(browser, options) {
  const page = await browser.newPage(options);
  if (dir) await page.coverage.startJSCoverage({resetOnNavigation:false});
  return page;
}

export async function testPage(t, browser, options) {
  let page;
  t.after(async () => {
    try {
      if (page) await closePage(page);
    } finally {
      await browser.close();
    }
  });
  page = await openPage(browser, options);
  return page;
}

export async function closePage(page) {
  if (dir) {
    const targets = sources();
    const hits = {};
    for (const {source,functions} of await page.coverage.stopJSCoverage()) {
      if (!source) continue;
      const ranges = functions.flatMap(fn => fn.ranges);
      // Narrower blocks override enclosing function counts, including branches
      // never taken. A line is hit if its first statement character executed.
      const covered = new Uint8Array(source.length);
      ranges.sort((a,b) => (b.endOffset-b.startOffset) - (a.endOffset-a.startOffset));
      for (const r of ranges) covered.fill(r.count > 0, r.startOffset, r.endOffset);
      for (const {file,code} of targets) {
        let offset = source.indexOf(code);
        if (offset < 0) continue;
        const lines = hits[file] ??= [];
        for (const [i,line] of code.split("\n").entries()) {
          if (covered[offset + line.search(/\S/)]) lines.push(i);
          offset += line.length + 1;
        }
      }
    }
    mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,randomUUID()+".json"),JSON.stringify(hits));
  }
  await page.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = readdirSync(dir).filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(join(dir,f))));
  let total = 0, missed = 0;
  for (const {file,code,start} of sources()) {
    const hit = new Set(reports.flatMap(report => report[file] || []));
    if (!reports.some(report => file in report)) throw Error("Missing browser source " + file);
    const gaps = [];
    let lines = 0;
    for (const [i,line] of code.split("\n").entries()) {
      if (/^\s*(?:\/\/.*|[{}();,\s]*)$/.test(line)) continue;
      lines++;
      if (!hit.has(i)) gaps.push(i+start);
    }
    total += lines;
    missed += gaps.length;
    console.log(file, ((1-gaps.length/lines)*100).toFixed(2)+"%", "uncovered", gaps.join(","));
  }
  console.log("Browser source lines", total-missed, "/", total, ((1-missed/total)*100).toFixed(2)+"%");
  if (missed * 100 > total * 15) process.exitCode = 1;
}
