import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {createBetaServer} from "./server.mjs";
import {readCandidates, readSelection} from "./curation.mjs";

test("only known public facts and narrative captions cross the Copilot boundary", () => {
  const facts = readCandidates({cards: [{id: "opened", values: [4]}, {id: "comeback", values: [100]}]});
  assert.deepEqual(facts.map(x => [x.id, x.values]), [["opened", [4]], ["comeback", [100]]]);
  for (const request of [
    {cards: [{id: "private", values: [4]}]},
    {cards: [{id: "opened", values: ["prompt"]}]},
    {cards: [{id: "opened", values: [4], repository: "octocat/example"}]},
    {cards: [{id: "opened", values: [4]}], login: "octocat"}
  ]) assert.throws(() => readCandidates(request));
  const curation = [{id: "comeback", caption: "The comeback deserved its own card."}];
  assert.deepEqual(readSelection(JSON.stringify({cards: curation}), facts), curation);
  for (const cards of [
    [{id: "opened", caption: "You opened 999 pull requests."}],
    [{id: "merged", caption: "Everything merged."}],
    [...curation, ...curation]
  ]) assert.throws(() => readSelection(JSON.stringify({cards}), facts));
});

test("GitHub OAuth PKCE authorizes one same-origin curation on the visitor token", async t => {
  const appURL = "https://beta.example.test";
  const work = [];
  let challenge;
  let scope = "";
  let clock = Date.now();
  const server = createBetaServer({appURL, clientId: "app-id", clientSecret: "app-secret", html: "recap"}, {
    now: () => clock,
    request: async (url, options) => {
      if (url.endsWith("/access_token")) {
        assert.equal(options.body.get("redirect_uri"), `${appURL}/auth/callback`);
        assert.equal(createHash("sha256").update(options.body.get("code_verifier")).digest("base64url"), challenge);
        return Response.json({access_token: "gho_visitor", scope});
      }
      assert.equal(url, "https://api.github.com/user");
      assert.equal(options.headers.Authorization, "Bearer gho_visitor");
      return Response.json({login: "octocat", type: "User", email: "unused@example.test"});
    },
    curate: async (token, facts) => {
      work.push({token, facts});
      return [{id: "comeback", caption: "Back from the archives."}];
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const local = (path, options) => fetch(base + path, {redirect: "manual", ...options});
  const cook = response => response.headers.getSetCookie().at(-1).split(";")[0];
  async function start() {
    const response = await local("/auth/github");
    const auth = new URL(response.headers.get("location"));
    assert.equal(auth.origin + auth.pathname, "https://github.com/login/oauth/authorize");
    assert.equal(auth.searchParams.get("scope"), "");
    assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
    assert.match(response.headers.get("set-cookie"), /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
    challenge = auth.searchParams.get("code_challenge");
    return {path: `/auth/callback?code=valid-code&state=${auth.searchParams.get("state")}`, cookie: cook(response)};
  }
  const invalid = await start();
  assert.equal((await local(`${invalid.path}-bad`, {headers: {Cookie: invalid.cookie}})).headers.get("location"), "/?auth=retry");
  assert.equal((await local(invalid.path, {headers: {Cookie: invalid.cookie}})).headers.get("location"), "/?auth=retry");
  const expired = await start();
  clock += 11 * 60 * 1000;
  assert.equal((await local(expired.path, {headers: {Cookie: expired.cookie}})).headers.get("location"), "/?auth=retry");

  scope = "repo";
  const broad = await start();
  assert.equal((await local(broad.path, {headers: {Cookie: broad.cookie}})).headers.get("location"), "/?auth=retry");
  scope = "";
  const valid = await start();
  const response = await local(valid.path, {headers: {Cookie: valid.cookie}});
  assert.equal(response.headers.get("location"), "/");
  const session = cook(response);
  const viewer = await local("/api/viewer", {headers: {Cookie: session}});
  assert.deepEqual(await viewer.json(), {enabled: true, login: "octocat"});

  const submit = (origin, cookie, body) => local("/api/curate", {
    method: "POST", headers: {Origin: origin, Cookie: cookie, "Content-Type": "application/json"}, body: JSON.stringify(body)
  });
  const facts = {cards: [{id: "comeback", values: [100]}]};
  assert.equal((await submit("https://another.example.test", session, facts)).status, 403);
  assert.equal((await submit(appURL, "", facts)).status, 401);
  assert.equal((await submit(appURL, session, {...facts, login: "octocat"})).status, 400);
  const success = await submit(appURL, session, facts);
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), {cards: [{id: "comeback", caption: "Back from the archives."}]});
  assert.equal((await submit(appURL, session, facts)).status, 401);
  assert.equal(work.length, 1);
  assert.equal(work[0].token, "gho_visitor");
  assert.ok(!JSON.stringify(work).includes("octocat"));
});
