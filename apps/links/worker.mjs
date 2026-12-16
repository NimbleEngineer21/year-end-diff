const main = "https://yearenddiff.dev";
const short = "https://mydiff.dev";
const username = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
const path = /^\/([^/]+)(?:\/(\d{4})(?:\/([a-z-]{1,24}))?)?\/?$/;
const redirect = (to) => Response.redirect(to,308);
const missing = () => new Response("Recap link not found. Visit yearenddiff.dev to make yours.",{status:404});

// Keep the sitemap independent of usernames, query strings and previews.
// Leave crawler policy to the host. Crawlers must see the noindex directives.
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${main}/</loc></url>
  <url><loc>${main}/github-statistics/</loc></url>
</urlset>`;

// Never look up a visitor on the server. A crawler gets the same preview as
// a person. The browser follows the link to the public GitHub lookup.
async function recap(url, assets) {
  const parts = url.pathname.match(path);
  if (!parts || !username.test(parts[1])) return missing();
  const [,login,year="2026",slug] = parts;
  const prompt = !parts[2];
  if (Number(year)<2009 || Number(year)>new Date().getUTCFullYear()) return missing();
  const target = new URL(main);
  target.searchParams.set("u",login.toLowerCase());
  target.searchParams.set("y",year);
  const duet = url.searchParams.get("duet");
  const cut = url.searchParams.get("cut");
  if (duet && username.test(duet)) target.searchParams.set("duet",duet);
  if (cut && /^[a-z-]{1,20}(?:\.[a-z-]{1,20}){2}$/.test(cut)) target.searchParams.set("cut",cut);
  if (url.searchParams.get("utm_source")==="linkedin") target.searchParams.set("utm_source","linkedin");

  let title = "Public GitHub recap · Year-End Diff";
  let description = "Explore a year of public GitHub activity, then turn your own pull requests and commits into a free, shareable recap.";
  let image = main+"/social-preview.png";
  if (slug && !prompt) {
    const preview = await assets.fetch(new Request(main+"/share/"+slug+"/"));
    if (preview.ok) {
      await preview.body?.cancel();
      title = "Public GitHub recap · Year-End Diff";
      description = "Explore public pull requests by @" + login + " and see what made this year stand out. Make your own GitHub recap for free.";
      image = main+"/share/"+slug+"/preview.png";
    }
  }
  // login and year are strictly validated. Only the fixed, locally built
  // templates supply text. Keep the query out of preview metadata.
  const name = prompt ? "Look up @"+login+" · Year-End Diff" : "@"+login+" · "+year+" · "+title;
  if (prompt) description = "Generate a recap from public GitHub activity. See the stories behind the pull requests and commits without signing in.";
  const doc = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<link rel="icon" type="image/svg+xml" sizes="any" href="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2032%2032'%3E%3Crect%20width='32'%20height='32'%20rx='8'%20fill='%23201439'/%3E%3Cpath%20d='M8%2011h16M16%204v14'%20stroke='%23c1ff61'%20stroke-width='4'/%3E%3Cpath%20d='M8%2024h16'%20stroke='%23b595ff'%20stroke-width='4'/%3E%3C/svg%3E">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Year-End Diff">
<meta property="og:title" content="${name}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:alt" content="${title}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<style>
body{margin:0;background:#100f19;color:#fffaf1;font:1rem/1.5 "Avenir Next","Segoe UI",system-ui,sans-serif;display:grid;min-height:100svh;place-items:center}
main{width:min(88vw,34rem);padding-block:3rem}strong{font-weight:750}b{color:#baf4dc}
h1{font:clamp(2.75rem,7vw,4.75rem)/.98 Georgia,serif;letter-spacing:-.05em;margin:.7em 0 .35em}
a{color:inherit;text-underline-offset:4px;overflow-wrap:anywhere}p{max-width:42ch;color:#d4cbe2}
#open{display:inline-block;padding:.85rem 1.35rem;background:#baf4dc;color:#10241d;border-radius:10px;text-decoration:none;font-weight:700;margin:1rem 0}
h1 a{text-decoration:none}h1 a:hover{text-decoration:underline;text-decoration-thickness:.04em}
a:focus-visible{outline:3px solid #ffe0ad;outline-offset:5px}
</style></head><body><main><strong><b>+ / −</b> &nbsp; Year-End Diff</strong>
<h1><a rel="noreferrer" href="https://github.com/${login}">@${login}</a>’s public year.</h1>
<p>Explore their ${year} GitHub pull requests and commits.</p>
<a id="open" href="${target.href.replaceAll("&","&amp;")}">View public recap →</a>
<p>Anyone can look up this profile. The owner may never have used Year-End Diff.</p>
<a href="${main}/">Make yours</a></main>
${prompt ? "" : '<script>location.replace(document.getElementById("open").href)</script>'}</body></html>`;
  return new Response(doc,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store, no-transform",
    "referrer-policy":"no-referrer","x-content-type-options":"nosniff","x-robots-tag":"noindex",
    "content-security-policy":"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
}

export default {
  async fetch(request,{ASSETS}) {
    const url = new URL(request.url);
    if (!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405});
    const host = url.hostname.replace(/^www\./,"");
    const origin = "https://"+host;
    if (![main,short].includes(origin)) return missing();
    // Collapse aliases in one hop. A short handle is a lookup, not a homepage.
    if (url.pathname==="/index.html" || (origin===short && url.pathname==="/")) {
      return redirect(main+"/"+url.search);
    }
    if (origin===main) {
      if (["/github-statistics","/github-statistics/index.html"].includes(url.pathname)) {
        return redirect(main+"/github-statistics/"+url.search);
      }
      if (url.pathname==="/favicon.ico") return redirect(main+"/favicon.svg");
    }
    if (url.origin!==origin) return redirect(origin+url.pathname+url.search);
    if (origin===short) {
      const response = await recap(url,ASSETS);
      return request.method==="HEAD" ? new Response(null,response) : response;
    }
    if (url.pathname==="/robots.txt" || url.pathname==="/sitemap.xml") {
      const xml = url.pathname==="/sitemap.xml";
      const content = xml ? sitemap : `Sitemap: ${main}/sitemap.xml\n`;
      return new Response(request.method==="HEAD" ? null : content, {headers:{
        "content-type":(xml ? "application/xml" : "text/plain")+"; charset=utf-8",
        "x-content-type-options":"nosniff"
      }});
    }
    // Only serve the public release bundle, even if a local build directory
    // also contains unrelated files. No query, cookie or headers go upstream.
    if (!/^\/(?:github-statistics\/(?:preview\.png)?|favicon\.svg|social-preview\.png|share\/[a-z-]+\/(?:index\.html|preview\.png)?)?$/.test(url.pathname)) return missing();
    const response = await ASSETS.fetch(new Request(main+url.pathname));
    const output = new Response(request.method==="HEAD"?null:response.body,response);
    output.headers.set("referrer-policy","no-referrer");
    output.headers.set("x-content-type-options","nosniff");
    if (!/\.(?:png|svg)$/.test(url.pathname)) {
      output.headers.set("cache-control","no-cache, no-transform");
      if (url.pathname.startsWith("/share/") || url.searchParams.has("u") || url.searchParams.has("duet") || url.searchParams.has("cut")) {
        output.headers.set("x-robots-tag","noindex");
      }
    }
    return output;
  }
};
