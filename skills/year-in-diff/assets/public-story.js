"use strict";

// Give the opener and the share card the same story. A sample can establish
// that something happened, but not that it happened exclusively or most often.
function personalizePublicStory(cards, facts) {
  const {ranked, outside, months, allOpenings} = facts;
  const story = cards.map(card => ({...card}));
  const byID = new Map(story.map(card => [card.id, card]));
  const opened = byID.get("opened");
  const merged = byID.get("merged");
  const repos = byID.get("repos");
  const calendar = byID.get("months");
  const comeback = byID.get("comeback");
  const profile = byID.get("public-repos");
  const finale = byID.get("public");
  const streak = byID.get("streak");
  const quick = byID.get("quick-merge");
  const burst = byID.get("burst");
  const weekend = byID.get("weekend");
  const activeMonths = months.filter(Boolean).length;
  const peak = Math.max(...months);
  const peakMonth = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"][months.indexOf(peak)];
  const allDates = allOpenings && months.reduce((sum, n) => sum + n, 0) === opened?.value;
  const homeBase = allOpenings && opened?.value >= 4 && ranked.length === 1 && ranked[0][1] === opened.value;

  // Openings and merges are independent searches. A merge can belong to
  // last year's PR, so never present their ratio as a success rate.
  if (opened) {
    opened.title = "You hit “Create”";
    opened.quip = opened.value === 1 ? "Some stories fit in a single pull request." :
      opened.value >= 100 ? "At this point, “Create pull request” deserves a keyboard shortcut." :
      "The hardest part? Naming the branch.";
  }
  if (merged) {
    merged.quip = merged.value === 1 ? "One purple badge. Very satisfying." :
      merged.value >= 100 ? "Triple digits in purple. That’s a lot of confetti." :
      "That little purple badge never gets old.";
  }
  if (repos) {
    repos.title = homeBase ? "Your home repo" : "Your PR map";
    if (homeBase) repos.quip = "Your terminal could probably type that path by itself.";
    else if (outside >= 5) repos.quip = "Your pull requests could use a passport.";
    else if (outside >= 2) repos.quip = `You opened PRs in at least ${outside} repos owned by other accounts.`;
    else if (outside === 1) repos.quip = "Your diff made it beyond your own namespace.";
    else repos.quip = ranked.length > 1 ? "How many terminal tabs did this take?" : "Every diff needs a home.";
  }
  if (calendar) {
    const peaks = months.filter(n => n === peak).length;
    calendar.quip = activeMonths === 12 ? "A public PR in every month. All twelve of them." :
      peaks === 1 ? `${peakMonth} takes the lead with ${peak} openings on this chart.` :
      `${peaks} months tied for first. We’ll need a bigger podium.`;
  }
  if (comeback) {
    comeback.quip = comeback.value >= 180 ? "Welcome back. The dependencies have missed you." :
      "The rare “I’ll circle back” that actually happened.";
  }
  if (profile) {
    profile.quip = "Public pull requests tell just one part of the story.";
  }

  // Use only hooks that have a supporting card in this deck. Preserve the
  // original share title on sparse profiles instead of assigning a persona.
  let opener = opened ?? merged ?? profile;
  function lead(card, title, quip) {
    opener = card;
    finale.title = title;
    finale.quip = quip;
  }
  if (comeback) {
    lead(comeback, "The Comeback Kid", `${comeback.value} days between observed PRs in one repo.`);
  } else if (calendar && activeMonths === 12) {
    lead(calendar, "The Regular", "You opened a PR every month of the year (UTC).");
  } else if (streak && (!quick || quick.value >= 60 || streak.value >= 7)) {
    lead(streak, "On a Roll", `You opened PRs on ${streak.value} consecutive days (UTC).`);
  } else if (quick) {
    const time = quick.value === 1 ? "1 second" : `${quick.value} seconds`;
    lead(quick, "The Speedrunner", `One public PR merged in ${time}.`);
  } else if (burst) {
    lead(burst, "The Serial Opener", `You opened ${burst.value} PRs in a single day (UTC).`);
  } else if (repos && outside >= 5) {
    lead(repos, "The Frequent Flyer", `PRs in at least ${outside} repos owned by other accounts.`);
  } else if (repos && homeBase) {
    lead(repos, "The Resident", `All ${opened.value} public PRs opened in the same repo.`);
  } else if (weekend) {
    lead(weekend, "The Weekend Edition", `At least ${weekend.value} PRs opened on weekends (UTC).`);
  } else if (calendar && allDates && peak >= 3 && peak * 2 > opened.value) {
    lead(calendar, `The ${peakMonth} Rush`, `${peak} of ${opened.value} PRs opened in ${peakMonth} (UTC).`);
  } else if (opened?.value >= 100) {
    lead(opened, "The Century Club", "A hundred public PRs was just the entry fee.");
  } else if (facts.partial) {
    finale.quip = "A few pages are missing from this yearbook.";
  } else if (opener && !profile) {
    finale.quip = "Put this one in the README.";
  }

  // Prefer the positive merge count over a zero when all openings predate
  // the reporting period. Keep the original labels and values together.
  if (merged && finale.items[0]?.[1] === 0 && finale.items[1]?.[1] === merged.value) {
    finale.items = [finale.items[1], finale.items[0], ...finale.items.slice(2)];
  }
  const early = [opener, opened, repos, byID.get("weekday-quiz")];
  const late = [calendar, byID.get("hours"), merged, finale];
  function position(card) {
    if (early.includes(card)) return early.indexOf(card);
    if (late.includes(card)) return early.length + 1 + late.indexOf(card);
    return early.length;
  }
  return story.sort((a, b) => position(a) - position(b));
}
