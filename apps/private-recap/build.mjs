// Reuse the offline SVG renderer. Exclude all public collection, sharing,
// tracking and demo data from the Worker document.
import {readFile,writeFile} from "node:fs/promises";
const read = file => readFile(new URL(file,import.meta.url),"utf8");
const asset = file => read("../../skills/year-in-diff/assets/"+file);
const template = await asset("deck.html");
const intro = await read("intro.html");
const client = await read("client.js");
const page = template
  .replace(/<aside class="web-intro">[\s\S]*?<\/aside>/,()=>intro)
  .replace('id="deck-player"', 'id="deck-player" hidden')
  .replace(/<div id="public-actions"[\s\S]*?<div class="row exports">/,'<button id="replay-public" hidden>Replay recap</button><div class="row exports">')
  .replace('@@SHELL@@','shell web-demo private')
  .replace('@@DATA@@', JSON.stringify({year:2026,mode:"private",cards:[]}))
  .replace('@@PUBLIC_RECAP@@',()=>"<script>"+client+"</script>")
  .replace('@@SOCIAL_PREVIEW@@', '<meta name="referrer" content="no-referrer">')
  .replace('@@COFFEE_SUPPORT@@','').replace('@@FALLBACK@@','')
  .replace('Share card</button>', 'Summary</button>')
  .replaceAll('<script>', '<script nonce="__NONCE__">');
if (/@(@[A-Z_]+)@@|posthog|social-links|public-form/i.test(page.replace(/<style>[\s\S]*?<\/style>/g,"")) || !page.includes("private-entry")) {
  throw Error("Check the shared deck template");
}
const js = [
  await asset("public-variety.js"),await asset("public-story.js"),await read("story.js"),
  "const page = "+JSON.stringify(page)+";",
  'export function render(nonce,slug){return page.replaceAll("__NONCE__",nonce).replaceAll("__APP__",slug)}'
].join("\n");
await writeFile(new URL("page.generated.mjs",import.meta.url),js);
