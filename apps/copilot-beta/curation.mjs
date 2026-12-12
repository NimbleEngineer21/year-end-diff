import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {CopilotClient, RuntimeConnection} from "@microsoft/copilot-sdk";

const facts = new Map([
  ["opened", {meaning: "Public pull requests opened", count: [1, 1]}],
  ["merged", {meaning: "Public pull requests merged", count: [1, 1]}],
  ["repos", {meaning: "Public PRs in each of the most active repositories in the recent sample", count: [1, 4]}],
  ["months", {meaning: "Public PR openings, January through December, from the recent sample", count: [12, 12]}],
  ["comeback", {meaning: "Days between observed public PRs in the same repository", count: [1, 1]}],
  ["public-repos", {meaning: "Public repositories visible on the profile today", count: [1, 1]}]
]);

export function readCandidates(body) {
  if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.cards) ||
      body.cards.length < 1 || body.cards.length > facts.size) throw new Error("Invalid card candidates");
  const used = new Set();
  return body.cards.map(card => {
    const fact = facts.get(card?.id);
    if (!fact || Object.keys(card).length !== 2 || used.has(card.id) || !Array.isArray(card.values) ||
        card.values.length < fact.count[0] || card.values.length > fact.count[1] ||
        card.values.some(value => !Number.isSafeInteger(value) || value < 0 || value > 1e9)) {
      throw new Error("Invalid card fact");
    }
    used.add(card.id);
    return {id: card.id, meaning: fact.meaning, values: card.values};
  });
}

export function readSelection(text, candidates) {
  if (typeof text !== "string" || text.length > 2500) throw new Error("Invalid Copilot response");
  const content = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  const selection = JSON.parse(content);
  if (!Array.isArray(selection?.cards) || selection.cards.length < 1 ||
      selection.cards.length > Math.min(4, candidates.length)) throw new Error("Invalid Copilot selection");
  const available = new Set(candidates.map(card => card.id));
  return selection.cards.map(card => {
    const caption = typeof card?.caption === "string" ? card.caption.trim() : "";
    if (!available.delete(card?.id) || !caption || caption.length > 100 || /[\p{N}\p{Cc}<>]|https?:|www\./iu.test(caption)) {
      throw new Error("Invalid Copilot caption or card");
    }
    return {id: card.id, caption};
  });
}

export async function curateCards(token, candidates) {
  if (!/^gh[ou]_[\w-]+$/.test(token)) throw new Error("Copilot requires an explicit GitHub user token");
  const directory = await mkdtemp(join(tmpdir(), "yid-copilot-"));
  const client = new CopilotClient({
    mode: "empty",
    github: {useLoggedInUser: false},
    runtime: RuntimeConnection.forSpawnedStdio({
      baseDirectory: directory, workingDirectory: directory, sessionIdleTimeoutSeconds: 60,
      env: {PATH: process.env.PATH, LANG: "C.UTF-8"}
    })
  });
  const deadline = setTimeout(() => { void client.forceStop().catch(() => {}); }, 55000);
  let session;
  try {
    session = await client.createSession({
      workingDirectory: directory, enableConfigDiscovery: false, tools: {availableTools: []},
      github: {token, telemetryEnabled: false},
      state: {infiniteSessions: {enabled: false}, enableCrossSessionStore: false, skipEmbeddingRetrieval: true},
      execution: {maxToolTurns: 1}
    });
    const result = await session.sendAndWait({prompt: [
      "Curate a short Year-End Diff story from the supplied public GitHub facts.",
      `Choose ${Math.min(3, candidates.length)} or ${Math.min(4, candidates.length)} different cards. Put the most memorable first and give the deck an arc.`,
      "Write one playful, kind caption of at most 100 characters for each card.",
      "The renderer already shows the figures. Keep figures, handles, URLs, unsupported claims, and ranking against others out of captions.",
      "Return only JSON with this shape: {\"cards\":[{\"id\":\"one supplied id\",\"caption\":\"a short caption\"}]}",
      JSON.stringify(candidates)
    ].join("\n")}, 42000);
    return readSelection(result?.data.content, candidates);
  } finally {
    try {
      if (session) await client.deleteSession(session.sessionId).catch(() => {});
      await client.forceStop().catch(() => {});
    } finally {
      clearTimeout(deadline);
      await rm(directory, {recursive: true, force: true});
    }
  }
}
