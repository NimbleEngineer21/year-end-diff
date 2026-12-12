import {createHash, randomBytes, timingSafeEqual} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {curateCards, readCandidates} from "./curation.mjs";

const signInTTL = 10 * 60 * 1000;
const sessionTTL = 15 * 60 * 1000;
const maxPending = 250;
const maxBody = 4096;
const username = /^(?!.*--)[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const randomKey = () => randomBytes(32).toString("base64url");

function cookie(req, name) {
  return req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function takeLive(map, key, now) {
  const value = map.get(key);
  map.delete(key);
  return value?.expires > now ? value : undefined;
}

function expire(map, now) {
  for (const [id, record] of map) if (record.expires <= now) map.delete(id);
}

function addLive(map, key, value, now) {
  expire(map, now);
  if (map.size >= maxPending) return false;
  map.set(key, value);
  return true;
}

function sameState(received, expected) {
  if (!received || received.length !== expected.length || !/^[\w-]+$/.test(received)) return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

async function readJSON(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({destroyOnReturn: false})) {
    bytes += chunk.length;
    if (bytes > maxBody) throw new Error("request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJSON(res, status, data) {
  res.writeHead(status, {"Content-Type": "application/json; charset=utf-8"});
  res.end(JSON.stringify(data));
}

function redirect(res, location) {
  res.writeHead(303, {Location: location});
  res.end();
}

export function createBetaServer({appURL, clientId, clientSecret, html, preview}, {
  request = fetch, curate = curateCards, now = Date.now
} = {}) {
  const base = new URL(appURL);
  const secure = base.protocol === "https:";
  if (base.username || base.password || base.pathname !== "/" || base.search || base.hash ||
      (!secure && !(base.protocol === "http:" && base.hostname === "127.0.0.1"))) {
    throw new Error("APP_URL must be an HTTPS origin or http://127.0.0.1 for local development");
  }
  if (Boolean(clientId) !== Boolean(clientSecret)) throw new Error("Set both GitHub OAuth credentials");
  const enabled = Boolean(clientId);
  const callback = new URL("/auth/callback", base).href;
  const flows = new Map();
  const sessions = new Map();
  let curating = false;
  const prefix = secure ? "__Host-" : "";
  const flowCookie = `${prefix}yid-oauth`;
  const sessionCookie = `${prefix}yid-session`;
  const setCookie = (name, value, lifetime) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${lifetime}${secure ? "; Secure" : ""}`;

  const server = createServer({requestTimeout: 15000, headersTimeout: 10000}, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, base);
      if (req.method === "GET" && url.pathname === "/health") return sendJSON(res, 200, {ok: true, signIn: enabled});
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, {"Content-Type": "text/html; charset=utf-8"});
        res.end(html);
        return;
      }
      if (req.method === "GET" && url.pathname === "/social-preview.png" && preview) {
        res.writeHead(200, {"Content-Type": "image/png"});
        res.end(preview);
        return;
      }
      if (req.method === "GET" && url.pathname === "/auth/github") {
        if (!enabled) return redirect(res, "/");
        const prev = cookie(req, flowCookie);
        flows.delete(prev);
        const state = randomKey();
        const verifier = randomKey();
        const key = randomKey();
        if (!addLive(flows, key, {state, verifier, expires: now() + signInTTL}, now())) {
          return redirect(res, "/?auth=retry");
        }
        const authorize = new URL("https://github.com/login/oauth/authorize");
        authorize.search = new URLSearchParams({
          client_id: clientId, redirect_uri: callback, state, scope: "", allow_signup: "false",
          code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256"
        });
        res.setHeader("Set-Cookie", setCookie(flowCookie, key, signInTTL / 1000));
        return redirect(res, authorize.href);
      }
      if (req.method === "GET" && url.pathname === "/auth/callback") {
        res.setHeader("Set-Cookie", setCookie(flowCookie, "", 0));
        const flow = takeLive(flows, cookie(req, flowCookie), now());
        const code = url.searchParams.get("code");
        if (!flow || !sameState(url.searchParams.get("state"), flow.state) || !/^[\w-]{1,256}$/.test(code ?? "")) {
          return redirect(res, "/?auth=retry");
        }
        try {
          const exchanged = await request("https://github.com/login/oauth/access_token", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(8000), headers: {Accept: "application/json"},
            body: new URLSearchParams({client_id: clientId, client_secret: clientSecret, redirect_uri: callback, code, code_verifier: flow.verifier})
          });
          if (!exchanged.ok) throw new Error("GitHub code exchange failed");
          const {access_token: token, scope = ""} = await exchanged.json();
          if (!/^gh[ou]_[\w-]+$/.test(token ?? "") || typeof scope !== "string" ||
              scope.split(/[ ,]+/).some(permission => permission && !["read:user", "offline_access"].includes(permission))) {
            throw new Error("GitHub did not return a least-privilege user token");
          }
          const identity = await request("https://api.github.com/user", {
            signal: AbortSignal.timeout(8000), redirect: "error", headers: {
              Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "Year-End-Diff"
            }
          });
          if (!identity.ok) throw new Error("GitHub identity lookup failed");
          const user = await identity.json();
          if (user.type !== "User" || typeof user.login !== "string" || !username.test(user.login)) {
            throw new Error("GitHub did not return an individual account");
          }
          sessions.delete(cookie(req, sessionCookie));
          const id = randomKey();
          if (!addLive(sessions, id, {login: user.login, token, expires: now() + sessionTTL}, now())) {
            return redirect(res, "/?auth=retry");
          }
          res.setHeader("Set-Cookie", [setCookie(flowCookie, "", 0), setCookie(sessionCookie, id, sessionTTL / 1000)]);
          return redirect(res, "/");
        } catch {
          return redirect(res, "/?auth=retry");
        }
      }
      const id = cookie(req, sessionCookie);
      const session = sessions.get(id);
      if (session && session.expires <= now()) sessions.delete(id);
      if (req.method === "GET" && url.pathname === "/api/viewer") {
        return sendJSON(res, 200, {enabled, login: sessions.get(id)?.login ?? null});
      }
      if (req.method === "POST" && url.pathname === "/api/curate") {
        if (req.headers.origin !== base.origin) return sendJSON(res, 403, {message: "Open the Copilot beta to generate a recap."});
        if (!sessions.has(id)) return sendJSON(res, 401, {message: "Sign in with GitHub to use your Copilot subscription."});
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) {
          return sendJSON(res, 415, {message: "The recap request must contain JSON."});
        }
        let cards;
        try {
          cards = readCandidates(await readJSON(req));
        } catch {
          return sendJSON(res, 400, {message: "The recap facts were incomplete. You can still use the public recap."});
        }
        if (curating) return sendJSON(res, 429, {message: "The beta is curating another recap. Try again in a moment."});
        // Consume the session before using Copilot so refreshes and duplicate clicks cannot repeat a run.
        const confirmed = takeLive(sessions, id, now());
        if (!confirmed) return sendJSON(res, 401, {message: "Your sign-in expired. Sign in again to continue."});
        curating = true;
        res.setHeader("Set-Cookie", setCookie(sessionCookie, "", 0));
        try {
          return sendJSON(res, 200, {cards: await curate(confirmed.token, cards)});
        } catch {
          return sendJSON(res, 502, {message: "Copilot couldn’t create this recap. Check your Copilot access, sign in again, or use the public recap."});
        } finally {
          curating = false;
        }
      }
      return sendJSON(res, 404, {message: "This page isn’t available."});
    } catch {
      if (!res.headersSent) sendJSON(res, 500, {message: "The Copilot beta is temporarily unavailable."});
      else res.end();
    }
  });
  const cleanup = setInterval(() => {
    expire(flows, now());
    expire(sessions, now());
  }, 60000).unref();
  server.once("close", () => clearInterval(cleanup));
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const dir = process.env.RECAP_ASSET_DIR || fileURLToPath(new URL("./public/", import.meta.url));
  const [html, preview] = await Promise.all([readFile(resolve(dir, "index.html")), readFile(resolve(dir, "social-preview.png"))]);
  const server = createBetaServer({
    appURL: process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${port}`,
    clientId: process.env.YID_GITHUB_CLIENT_ID, clientSecret: process.env.YID_GITHUB_CLIENT_SECRET, html, preview
  });
  server.listen(port, process.env.RENDER ? "0.0.0.0" : "127.0.0.1", () => console.log("Year-End Diff Copilot beta is listening"));
}
