import {exchange, Unavailable} from "./github.mjs";
import {render, story, scriptSources} from "./page.generated.mjs";

const cookie = "__Host-yid-flow";
const options = "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=";
function random() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}
function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
}
async function hash(text) {
  return encode(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))));
}

export async function handle(req, env, request = fetch) {
  const headers = new Headers({
    "cache-control":"private, no-store, no-transform, max-age=0", "referrer-policy":"no-referrer",
    "x-content-type-options":"nosniff", "x-frame-options":"DENY", "x-robots-tag":"noindex, nofollow",
    "cross-origin-opener-policy":"same-origin", "cross-origin-resource-policy":"same-origin",
    "content-security-policy":"default-src 'none'; script-src "+scriptSources+"; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  });
  function send(body,status=200,type="application/json") {
    headers.set("content-type",type+"; charset=utf-8");
    return new Response(body,{status,headers});
  }
  const error = (name,status=400) => send(JSON.stringify({error:name}),status);
  try {
    const url = new URL(req.url);
    // Keep old sign-in links working without sharing cookies or codes across domains.
    if (url.origin === env.LEGACY_ORIGIN) env = {...env, ORIGIN:url.origin};
    if (url.origin !== env.ORIGIN) return error("origin",403);
    if (!env.CLIENT_SECRET || !env.CLIENT_ID || !/^[a-z0-9-]+$/.test(env.APP_SLUG || "")) return error("setup",503);
    const path = url.pathname;
    if (req.method === "GET" && ["/","/installed","/callback"].includes(path)) {
      return send(render(env.APP_SLUG),200,"text/html");
    }
    const sameSiteJSON = req.headers.get("origin") === env.ORIGIN &&
      req.headers.get("content-type") === "application/json" &&
      Number(req.headers.get("content-length") ?? Infinity) <= 1024;
    if (path === "/start" && (req.method === "GET" || req.method === "POST")) {
      // Only a same-origin opt-in can start an enhanced flow. Bind that
      // choice to this PKCE exchange. URL parameters cannot turn it on.
      const insights = req.method === "POST";
      if (insights && (!sameSiteJSON || (await req.json()).insights !== true)) return error("origin",403);
      const verifier = random();
      const params = new URLSearchParams({client_id:env.CLIENT_ID, redirect_uri:env.ORIGIN+"/callback",
        state:await hash((insights ? "insights:" : "state:")+verifier), code_challenge:await hash(verifier),
        code_challenge_method:"S256", allow_signup:"false"});
      headers.set("set-cookie",cookie+"="+verifier+options+"600");
      const location = "https://github.com/login/oauth/authorize?"+params;
      if (insights) return send(JSON.stringify({location}));
      headers.set("location",location);
      return new Response(null,{status:302,headers});
    }
    if (req.method !== "POST" || path !== "/api/recap") return error("missing",404);
    if (!sameSiteJSON) return error("origin",403);
    const verifier = req.headers.get("cookie")?.split(/; */).find(s=>s.startsWith(cookie+"="))?.slice(cookie.length+1);
    const {state,code} = await req.json();
    if (!verifier || !/^[A-Za-z0-9_-]{43}$/.test(verifier) ||
        typeof code !== "string" || !/^[A-Za-z0-9_-]{8,256}$/.test(code)) return error("expired",403);
    const insights = state === await hash("insights:"+verifier);
    if (!insights && state !== await hash("state:"+verifier)) return error("expired",403);
    headers.set("set-cookie",cookie+"="+options+"0");
    const result = await exchange(env,code,verifier,request,insights);
    if (result.error) return send(JSON.stringify(result),422);
    // Explicit response allowlist. Never serialize collector records.
    const {year,installations,repositories,privateRepositories,opened,merged,sample,credits,revocationPending} = result;
    const coverage = credits && {descriptions:credits.scanned[0], commits:credits.scanned[1]+credits.scanned[2],
      partial:credits.partial || sample.length < opened, prFallback:credits.prFallback, sources:credits.sources};
    return send(JSON.stringify({year,installations,repositories,privateRepositories,opened,merged,
      sampled:sample.length,coverage,revocationPending,cards:story(result)}));
  } catch (e) {
    const reason = e instanceof Unavailable ? e.message : "unavailable";
    return error(reason,reason === "expired" ? 401 : 502);
  }
}

export default {fetch(req,env) { return handle(req,env); }};
