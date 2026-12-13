import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = path.resolve(process.argv[2] || "dist");
const main = path.join(root, "index.html");
const pageHTML = await readFile(main, "utf8");
const favicon = pageHTML.match(/<link rel="icon" [^>]+>/)?.[0] ?? "";
const marker = '<meta name="yid-story-previews" content="1">';
const image = pageHTML.match(/<meta property="og:image" content="(https:[^"]+)">/)?.[1];
if (!image || !pageHTML.includes("const storyPreviews =")) throw Error("Build the public site first");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:1200, height:630}});
  await page.addScriptTag({path:fileURLToPath(new URL("../skills/year-in-diff/assets/public-preview.js", import.meta.url))});
  await page.evaluate(() => {
    document.body.style.margin = "0";
    const canvas = document.body.appendChild(document.createElement("canvas"));
    canvas.width = 1200;
    canvas.height = 630;
    const c = canvas.getContext("2d");
    window.draw = (title, caption, index) => {
      const accent = ["#c1ff61", "#ffad78", "#8bf7e7", "#ffc2fa"][index % 4];
      c.fillStyle = "#201439";
      c.fillRect(0, 0, 1200, 630);
      c.save();
      c.translate(1010,320);
      c.rotate(-.32);
      for (let i=0; i<7; i++) {
        c.beginPath();
        c.arc(i*17,0,230-i*23,0,Math.PI*2);
        c.strokeStyle = i===6 ? accent : "#9371fc";
        c.lineWidth = 13;
        c.stroke();
      }
      c.restore();
      function text(str, x, y, size, color, width=690) {
        c.font = "900 " + size + "px Arial, sans-serif";
        c.fillStyle = color;
        c.fillText(str,x,y,width);
      }
      text("+ / −",64,86,40,accent);
      text("Year-End Diff",186,86,39,"white");
      const parts = title.split(" ");
      const split = parts[0] === "The" && parts[1].length > 6 ? 1 : parts.length - 1;
      text(parts.slice(0,split).join(" "),60,274,112,"white");
      text(parts.slice(split).join(" "),60,395,120,accent);
      text(caption,66,474,35,"#e2d9ff");
      text("OPEN RECAP    ↗",68,573,24,accent);
    };
  });
  let n = 0;
  for (const [title, [slug, caption]] of Object.entries(await page.evaluate(() => storyPreviews))) {
    const dir = path.join(root, "share", slug);
    const url = new URL("share/" + slug + "/preview.png", image);
    await mkdir(dir, {recursive:true});
    await page.evaluate(args => window.draw(...args), [title,caption,n++]);
    await page.screenshot({path:path.join(dir,"preview.png")});
    // Preserve the query for the player. A visitor cannot change the target origin or path.
    await writeFile(path.join(dir, "index.html"), `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
${favicon}
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${title} · Year-End Diff</title>
<meta property="og:type" content="website">
<meta property="og:title" content="${title} · Year-End Diff">
<meta property="og:description" content="${caption} Open the recap and make yours.">
<meta property="og:image" content="${url.href}">
<meta property="og:image:alt" content="${title} · Year-End Diff">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
</head><body><a href="../../">Open Year-End Diff with JavaScript enabled</a>
<script>
const target = new URL("../../", location.href);
target.search = location.search;
location.replace(target.href);
</script></body></html>
`);
  }
  if (!pageHTML.includes(marker)) await writeFile(main, pageHTML.replace("</head>",marker + "\n</head>"));
  console.log("Built",n,"static story previews");
} finally {
  await browser.close();
}
