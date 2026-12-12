"use strict";

// Only card IDs and numeric observations cross the model boundary. Neither the
// model nor a shared URL can set display text, GitHub queries or metric values.
function numericCardFacts(cards) {
  return cards.flatMap(card => {
    if (card.layout === "share" || card.layout === "quiz" || card.id === "ai-credits") return [];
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
    const response = await session.prompt(
      "Edit a developer’s year into exactly three different cards. Lead with the most surprising pattern, " +
      "add context, then end on a win. Favor specific stories over raw totals. Use each ID only once. " +
      "Numbers are public PR counts unless noted. Repos are counts per repository, months and hours are histograms, " +
      "comeback is days between openings, streak is consecutive days, burst is openings in a day, " +
      "quick-merge is seconds to merge and weekend counts Saturday and Sunday openings. Times are UTC. " +
      "Return a JSON array of three distinct IDs in story order. Candidates: " + JSON.stringify(candidates),
      {signal, responseConstraint: {
        type: "array", items: {type: "string", enum: candidates.map(card => card.id)}, minItems: 3, maxItems: 3
      }});
    signal.throwIfAborted();
    const picks = JSON.parse(response);
    if (!publicCut(cards, picks)) throw new Error("Invalid highlight selection");
    return picks;
  } finally {
    session.destroy();
  }
}
