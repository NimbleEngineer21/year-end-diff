// Reuse the offline SVG renderer. Exclude all public collection, sharing,
// tracking and demo data from the Worker document.
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const read = file => readFile(new URL(file,import.meta.url),"utf8");
const asset = file => read("../../skills/year-in-diff/assets/"+file);
const template = await asset("deck.html");
const intro = await read("intro.html");
const client = await read("client.js");
const markdown = await asset("recap-markdown.js");
const page = template
  .replace('@@PAGE_META@@', '<title>Private recap · Year-End Diff</title>')
  .replace(/<aside class="web-intro">[\s\S]*?<\/aside>/,()=>intro)
  .replace('id="deck-player"', 'id="deck-player" hidden')
  .replace(/<div id="public-actions"[\s\S]*?<div class="row exports">/,'<button id="replay-public" hidden>Replay recap</button><div class="row exports">')
  .replace('@@SHELL@@','shell web-demo private')
  .replace('@@DATA@@', JSON.stringify({year:2026,mode:"private",cards:[]}))
  .replace('@@RECAP_MARKDOWN@@',()=>markdown)
  .replace('@@PUBLIC_RECAP@@',()=>"<script>"+client+"</script>")
  .replace('@@SOCIAL_PREVIEW@@', '<meta name="referrer" content="no-referrer">')
  .replace('@@COFFEE_SUPPORT@@','').replace('@@FALLBACK@@','')
  .replace('<div class="row exports">','<p class="export-note">Exports hide names but include counts and timing. Review before sharing.</p><div class="row exports">')
  .replace(/\r\n?/g, "\n");
if (/@(@[A-Z_]+)@@|posthog|social-links|public-form/i.test(page.replace(/<style>[\s\S]*?<\/style>/g,"")) || !page.includes("private-entry")) {
  throw Error("Check the shared deck template");
}
// Authorize only the shipped inline scripts, even if a proxy rewrites HTML.
const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 2 || scripts.some(([,code]) => code.includes("__APP__"))) {
  throw Error("Check the private renderer and sign-in scripts");
}
const hashes = scripts.map(([,code]) => "'sha256-" + createHash("sha256").update(code).digest("base64") + "'");
const pattern = (await asset("credit-pattern.txt")).replace(/[\r\n]/g, "");
const js = [
  "const creditLine = new RegExp("+JSON.stringify(pattern)+", 'i');",
  await asset("credits.js"), "export {hasCredit, githubTime};",
  await asset("public-variety.js"),await asset("public-story.js"),await read("story.js"),
  "const page = "+JSON.stringify(page)+";",
  "export const scriptSources = " + JSON.stringify(hashes.join(" ")) + ";",
  'export function render(slug){return page.replaceAll("__APP__",slug)}'
].join("\n");
await writeFile(new URL("page.generated.mjs",import.meta.url),js);
