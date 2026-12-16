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
// Only hosted builds have a canonical directory. Keep demos self-contained.
const hosted = pageHTML.includes('<link rel="canonical"');
const guideSlot = "<!-- hosted statistics guide -->";
const iconPath = path.join(root,"favicon.svg");
if (hosted && !pageHTML.includes(marker)) {
  const svg = favicon.match(/href="data:image\/svg\+xml,([^"]+)"/)?.[1];
  if (!svg || !pageHTML.includes(guideSlot)) throw Error("Missing hosted icon or guide slot");
  await writeFile(iconPath,decodeURIComponent(svg));
}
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
    window.draw = (title, caption, slug) => {
      const mint = "#baf4dc", amber = "#ffe0ad", paper = "#fffaf1";
      c.fillStyle = "#171524";
      c.fillRect(0,0,1200,630);
      c.fillStyle = mint;
      c.font = 'bold 42px "Avenir Next","Segoe UI",system-ui,sans-serif';
      c.fillText("+ / −",72,88);
      c.fillStyle = paper;
      c.fillText("Year-End Diff",220,88);
      let size = 125;
      do {
        c.font = "italic "+size--+"px Georgia, serif";
      } while (c.measureText(title).width>1056 && size>66);
      c.fillText(title,68,264);
      c.font = '40px "Avenir Next","Segoe UI",system-ui,sans-serif';
      c.fillText(caption,74,341,1050);
      const line = (path,stroke=mint,width=8) => {
        c.strokeStyle=stroke;
        c.lineWidth=width;
        c.stroke(new Path2D(path));
      };
      const dot = (x,y,color=mint) => {
        c.fillStyle=color;
        c.beginPath();
        c.arc(x,y,19,0,Math.PI*2);
        c.fill();
      };
      if (slug==="comeback") {
        c.setLineDash([8,16]);
        line("M94 531H1106","#7e778d",3);
        c.setLineDash([]);
        line("M94 531C241 531 195 426 360 426H840C1005 426 959 531 1106 531");
        dot(94,531,amber);
        dot(1106,531);
      } else if (slug==="speedrunner") {
        for (let i=0;i<=60;i++) c.fillRect(85+i*17,533-(i%5?44:104),6,i%5?44:104);
        dot(595,563,amber);
      } else if (slug==="century") {
        line("M94 488H780");
        for (let i=0;i<10;i++) dot(94+i*76,488,i===9?amber:mint);
        c.fillStyle=amber;
        c.font='bold 128px "Avenir Next","Segoe UI",system-ui,sans-serif';
        c.fillText("100",850,532,260);
      } else if (slug==="burst") {
        line("M94 488H1106");
        for(const x of [94,406,490,574,658,742,1106]) dot(x,488,x===1106?amber:mint);
      } else if (["home","resident","flyer"].includes(slug)) {
        line("M94 534H1106","#746b89");
        line("M287 534C445 534 397 421 565 421H1106");
        dot(94,534);
        dot(287,534);
        dot(1106,534);
        dot(1106,421,amber);
      } else {
        const months = Object.entries(storyPreviews).filter(([key])=>key.endsWith(" Rush")).map(([, [month]])=>month);
        const count = slug==="weekend"?7:12;
        const step = 1060/count;
        for (let i=0;i<count;i++) {
          const active = slug==="weekend"?i>=5:!months.includes(slug)||months[i]===slug;
          c.fillStyle = active?mint:"#3d364d";
          c.fillRect(73+i*step,425,step-10,106);
        }
      }
    };
  });
  await page.evaluate(()=>window.draw("Your GitHub year in cards.", "Explore the changes you made this year.", "home"));
  await page.screenshot({path:path.join(root,"social-preview.png")});
  if (hosted) {
    const dir = path.join(root,"github-statistics");
    await mkdir(dir,{recursive:true});
    const template = await readFile(new URL("./statistics-guide.html",import.meta.url),"utf8");
    const home = new URL(".",image);
    await writeFile(path.join(dir,"index.html"),template
      .replaceAll("@@HOME@@",()=>home.href)
      .replaceAll("@@URL@@",()=>new URL("github-statistics/",home).href));
    await page.evaluate(()=>window.draw("GitHub statistics explained", "What counts in your year in review?", "burst"));
    await page.screenshot({path:path.join(dir,"preview.png")});
  }
  let n = 0;
  for (const [title, [slug, caption]] of Object.entries(await page.evaluate(() => storyPreviews))) {
    const dir = path.join(root, "share", slug);
    const url = new URL("share/" + slug + "/preview.png", image);
    await mkdir(dir, {recursive:true});
    await page.evaluate(args => window.draw(...args), [title,caption,slug]);
    await page.screenshot({path:path.join(dir,"preview.png")});
    n++;
    // Preserve the query for the player. A visitor cannot change the target origin or path.
    await writeFile(path.join(dir, "index.html"), `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
${hosted ? '<link rel="icon" type="image/svg+xml" href="../../favicon.svg">' : favicon}
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${title} · Year-End Diff</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Year-End Diff">
<meta property="og:title" content="${title} · Year-End Diff">
<meta property="og:description" content="${caption} Open this GitHub year in review, then turn your public activity into shareable cards for free.">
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
  if (!pageHTML.includes(marker)) {
    const html = hosted ? pageHTML
      .replace(favicon,'<link rel="icon" type="image/svg+xml" sizes="any" href="favicon.svg">')
      .replace("<!-- hosted coverage guide -->",'<div class="local-guide"><a href="github-statistics/#coverage" target="_blank" rel="noopener noreferrer">How coverage works ↗</a></div>')
      .replace(guideSlot,'<div class="local-guide"><a href="github-statistics/">How we count</a></div>') : pageHTML;
    await writeFile(main, html.replace("</head>",marker + "\n</head>"));
  }
  console.log("Built",n,"static story previews");
} finally {
  await browser.close();
}
