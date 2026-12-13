function hasCredit(value) {
  if (typeof value !== "string") return false;
  let fence = "";
  for (const raw of value.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split("\n")) {
    if (/^(?:    |\t)/.test(raw)) continue;
    const line = raw.trim();
    if (fence) {
      if (line.startsWith(fence)) fence = "";
    } else if (/^(```|~~~)/.test(line)) {
      fence = line.slice(0, 3);
    } else if (!line.startsWith(">") && creditLine.test(line)) return true;
  }
  return false;
}

// GitHub timestamps must include a time and zone. A date alone could
// otherwise turn into a midnight commit or an invented approval time.
function githubTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
  const day = new Date(value.slice(0, 10));
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  return Date.parse(value);
}

// Only aggregate counts reach the renderer. Each collector verifies scope
// and deduplicates the PRs and commits before counting their text.
function creditStories({counts, scanned, blank, overnight}) {
  const stories = [];
  if (blank >= 2) {
    stories.push({id: "minimalist", layout: "metric", title: "The Minimalist", value: blank,
      unit: `Of ${scanned[0]} sampled PRs had a blank description`,
      quip: "The diff had the floor.", theme: 5, motif: 24});
  }
  if (!counts.some(Boolean)) return stories;
  const labels = ["PR descriptions", "Merge commits", "Other commits"];
  const card = {id: "ai-credits", layout: "list", title: "AI in the credits", theme: 1, motif: 11,
    unit: "Explicit AI credits in the sample",
    quip: "Credits can be left out. They can’t tell us how much code AI wrote."};
  // Keep PR and commit samples separate. A single change can appear in both.
  const usePRs = counts[0] >= 2 && scanned[0] >= 3;
  const hits = usePRs ? counts[0] : counts[1] + counts[2];
  const total = usePRs ? scanned[0] : scanned[1] + scanned[2];
  if (hits >= 2 && total >= 3) {
    card.layout = "metric";
    card.value = Math.round(100 * hits / total) + "%";
    card.unit = `${hits} of ${total} sampled ${usePRs ? "PR descriptions" : "commit messages"} explicitly credited AI`;
  }
  // Show only sources that add information beyond the headline.
  const splitCommits = scanned[1] && scanned[2];
  card.items = labels.flatMap((name, i) => {
    if (!scanned[i] || (card.value && (usePRs ? i === 0 : i !== 0 && !splitCommits))) return [];
    return [[name, `${counts[i]} of ${scanned[i]}`]];
  });
  stories.push(card);
  if (overnight >= 2) {
    stories.push({id: "night-shift", layout: "metric", title: "The Night Shift", value: overnight,
      unit: "Sampled AI-credited commits authored from midnight to 6 am UTC",
      quip: "Somewhere, it was still yesterday.", theme: 3, motif: 20});
  }
  return stories;
}
