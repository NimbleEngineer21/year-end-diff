// Both text views read only the current card presentation. Keep collection
// records, URLs, draft posts and the unused cards in other mixes out of exports.
function recapContext() {
  if (deck.mode === "private") return "PRs from selected repos. Commit counts include public activity when checked. Names are hidden. Counts and timing may be sensitive.";
  if (publicRecap) {
    const partial = publicRecap.partial || publicRecap.openingsPartial || publicRecap.commitNotice;
    return (publicRecap.cut ? "Selected highlights from public GitHub activity." : "Public GitHub activity.") +
      (partial ? " Some results are incomplete." : "");
  }
  const scope = deck.mode === "demo" ? "Sample data." : "Local recap.";
  return scope + (cards === highlights && extraCards.length ? " Highlights only." : "");
}

function recapSections() {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function text(value) {
    if (Number.isFinite(value)) return display(value);
    if (typeof value !== "string") return "";
    return value.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ").trim();
  }
  return cards.map(card => {
    const lines = [];
    const fact = card.layout === "share" ? card.focus : card.layout === "metric" ? card : null;
    if (fact) lines.push([text(fact.value), text(fact.unit)].filter(Boolean).join(" "));
    if (fact?.dates?.length === 2) lines.push(fact.dates.map(text).join(" to "));
    if (card.layout === "hist") {
      const bins = card.bins.map((value, i) => {
        const label = card.bins.length === 12 ? months[i] : String(i).padStart(2, "0") + ":00";
        return label + " " + text(value);
      });
      for (let start = 0; start < bins.length; start += 6) lines.push(bins.slice(start, start + 6).join(" · "));
    }
    if (card.layout === "quiz") {
      const correct = text(card.options[card.answer]);
      if (correct) lines.push("Answer — " + correct);
    }
    if (card.layout === "poem") lines.push(...card.lines.map(text));
    if (["bars", "list", "share"].includes(card.layout) || ["ai-credits","ai_credits"].includes(card.id)) {
      for (const [name, value] of card.items ?? []) {
        if (text(name) && text(value)) lines.push(text(name) + " — " + text(value));
      }
    }
    if (card.layout !== "metric") lines.push(text(card.unit));
    if (!card.focus || card.focus.id === "public-repos") lines.push(text(card.quip));
    return {title: text(card.title), lines: lines.filter(Boolean)};
  });
}

function recapMarkdown() {
  // Escape each field before adding our own headings and bullets. A label
  // must never create an embedded image, mention, link or extra block.
  function escape(value) {
    return value.replace(/[\\`*_{}[\]|~#$]/g, "\\$&")
      .replaceAll("&", "&amp;").replaceAll("@", "&#64;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replace(/\b(https?|ftp):/gi, "$1&#58;").replace(/\bwww\./gi, "www&#46;")
      .replace(/^(\d+)\./, "$1\\.").replace(/^[-+=]/, "\\$&");
  }
  const year = publicRecap?.year ?? deck.year;
  const title = "# Year-End Diff" + (Number.isInteger(year) ? " · " + year : "");
  const blocks = [title, recapContext()];
  for (const {title, lines} of recapSections()) {
    blocks.push("## " + escape(title));
    if (lines.length) blocks.push(lines.map(line => "- " + escape(line)).join("\n"));
  }
  return blocks.join("\n\n") + "\n";
}

(() => {
  const review = $("markdown-review");
  const preview = $("markdown-preview");
  const status = $("markdown-status");
  $("copy-markdown").addEventListener("click", () => {
    if (!cards.length) return;
    setAutoplay(false);
    $("markdown-help").textContent = deck.mode === "private"
      ? "Names are hidden. Check counts, dates and timing before copying this private recap."
      : "Review the full text below. Check any names and activity details before sharing.";
    preview.value = recapMarkdown();
    preview.scrollTop = 0;
    review.showModal();
  });
  $("markdown-confirm").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(preview.value);
      if (review.open) status.textContent = "Markdown copied.";
    } catch {
      if (!review.open) return;
      preview.focus();
      preview.select();
      status.textContent = "Text selected. Use your device’s Copy command or press Ctrl+C or ⌘C.";
    }
  });
  function clearPreview() {
    preview.value = "";
    status.textContent = "";
  }
  review.addEventListener("close", clearPreview);
  window.addEventListener("pagehide", () => {
    if (review.open) review.close();
    clearPreview();
  });
})();
