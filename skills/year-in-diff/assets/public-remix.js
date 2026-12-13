"use strict";

// Only card IDs and numeric observations cross the model boundary. Neither the
// model nor a shared URL can set GitHub queries, metric values or the finale.
// Optional captions live only in the current tab and its exported PNGs.
function numericCardFacts(cards) {
  return cards.flatMap(card => {
    if (card.layout === "share" || card.layout === "quiz" || card.id?.startsWith("ai-") || card.id === "night-shift" || card.id === "orchestrator") return [];
    const values = card.bins ?? card.items?.map(pair => pair[1]) ?? [card.value];
    return values.length && values.every(Number.isSafeInteger) ? [{id: card.id, values}] : [];
  });
}

function publicCut(cards, picks) {
  if (!Array.isArray(picks) || picks.length !== 3 || new Set(picks).size !== 3) return null;
  const eligible = numericCardFacts(cards);
  if (eligible.length < 4 || !picks.every(id => eligible.some(card => card.id === id))) return null;
  const selected = picks.map(id => cards.find(card => card.id === id));
  return [...selected, cards.at(-1)];
}

function localEdit(cards, choices) {
  if (!Array.isArray(choices)) return null;
  const picks = choices.map(choice => typeof choice === "string" ? choice : choice?.id);
  const highlights = publicCut(cards, picks);
  if (!highlights) return null;
  const used = new Set();
  let captioned = false;
  for (const [i, choice] of choices.entries()) {
    const line = typeof choice?.caption === "string" ? choice.caption.trim() : "";
    // Preserve original copy on empty, repetitive or unsuitable model output.
    if (!line || line.length > 86 || used.has(line.toLowerCase()) ||
        /[\p{N}\p{C}<>@#\/]|https?:|www\.|\b(?:percent|fastest|slowest|best|worst|always|never|everyone|nobody|first|last|ranked|most|least)\b/iu.test(line)) continue;
    used.add(line.toLowerCase());
    highlights[i] = {...highlights[i], quip: line};
    captioned = true;
  }
  return {picks, highlights, captioned};
}

function editPrompt(candidates) {
  return "Edit a developer’s public GitHub year into three different cards. Lead with a surprise, add context, end on a win. " +
    "Write a witty one-line caption under ten words for each, like a kind teammate. " +
    "For example, ‘Even the loading spinner felt left out.’ No numbers, usernames, links, rankings, AI claims or invented facts. " +
    "Values are PR counts. Repos counts by repo, months and hours are histograms in UTC. " +
    "Comeback is days between PRs, streak is consecutive days, burst is PRs opened in a day, " +
    "quick-merge is seconds to merge, minimalist counts blank PR descriptions and weekend counts Saturday and Sunday openings. " +
    "Reply only with a JSON array of exactly three objects, each with a distinct candidate id and a caption in English. " +
    'Object format: {"id":"candidate-id","caption":"your one-liner"}. Candidates: ' + JSON.stringify(candidates);
}

function readEdit(cards, reply) {
  if (reply.length > 4096) return null;
  try {
    const choices = JSON.parse(reply.trim().replace(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i, "$1"));
    if (!Array.isArray(choices) || !choices.every(c => typeof c?.id === "string" && typeof c.caption === "string")) return null;
    return localEdit(cards, choices);
  } catch {
    return null;
  }
}

const remixOptions = {
  expectedInputs: [{type: "text", languages: ["en"]}],
  expectedOutputs: [{type: "text", languages: ["en"]}]
};

async function choosePublicCut(model, cards, signal, progress) {
  const candidates = numericCardFacts(cards);
  const session = await model.create({
    ...remixOptions, signal,
    monitor(monitor) {
      monitor.addEventListener("downloadprogress", event => {
        // Download completion can precede session creation. Reserve 100 for ready.
        if (!signal.aborted && Number.isFinite(event.loaded)) progress(Math.min(99, Math.round(event.loaded * 100)));
      });
    }
  });
  try {
    signal.throwIfAborted();
    progress(100);
    const response = await session.prompt(editPrompt(candidates),
      {signal, responseConstraint: {
        type: "array", minItems: 3, maxItems: 3,
        items: {type: "object", properties: {
          id: {type: "string", enum: candidates.map(card => card.id)},
          caption: {type: "string", maxLength: 86}
        }, required: ["id", "caption"], additionalProperties: false}
      }});
    signal.throwIfAborted();
    const edit = localEdit(cards, JSON.parse(response));
    if (!edit) throw new Error("Invalid highlight selection");
    return edit;
  } finally {
    session.destroy();
  }
}
