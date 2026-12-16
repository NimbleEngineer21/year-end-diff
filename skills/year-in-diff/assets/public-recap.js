"use strict";
(() => {
  const shell = document.querySelector(".web-demo");
  const form = $("public-form");
  const input = $("github-username");
  const player = $("deck-player");
  const formStatus = $("public-status");
  const activity = activityStatus(formStatus);
  const shareInput = $("public-link");
  const linkStatus = $("link-status");
  const actions = $("public-actions");
  const composer = $("composer");
  const draft = $("post-text");
  const postStatus = $("post-status");
  const preview = $("post-preview");
  $("start-demo").addEventListener("click", () => {
    answers.clear();
    setStory(highlights, 1);
  });
  // Keep one set of controls. On phones the intro is hidden during playback.
  const wide = matchMedia("(min-width: 760px)");
  function placeActions() {
    if (wide.matches) $("public-result-intro").append(actions);
    else $("encore").after(actions);
  }
  placeActions();
  wide.addEventListener("change", placeActions);
  const aiReviewButton = $("ai-reviews");
  const aiReviewStatus = $("ai-review-status");
  let pendingAIReviews = null;
  let aiReviews = [];
  const duetButton = $("public-duet");
  const duetStatus = $("public-duet-status");
  const remixButton = $("remix");
  const manual = $("manual-copilot");
  const dialog = $("handoff");
  // Reparenting an open dialog removes it from the top layer. Keep it
  // outside the controls that move when the viewport crosses 760px.
  document.body.append(dialog, composer);
  const promptField = $("handoff-prompt");
  const reply = $("handoff-reply");
  const remixStatus = $("remix-status");
  let pendingRemix = null;
  const defaultTitle = document.title;
  const sessionCards = new Map();
  const apiRoot = "https://api.github.com";
  const repoURL = /^https:\/\/api\.github\.com\/repos\/([a-z0-9-]+)\/([a-z0-9_.-]+)$/i;
  const reviewSampleSize = 50;
  const searchPageSize = 100;
  const duetSampleSize = 4;
  const reviewStates = new Set(["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"]);
  const posthog = deck.posthog;
  const collectAnalytics = posthog && location.protocol === "https:" &&
    navigator.globalPrivacyControl !== true && navigator.doNotTrack !== "1";
  // A random ID lives in memory for this page only, including when a recipient makes a recap.
  const visitID = collectAnalytics ? crypto.randomUUID?.() : null;
  // Only recognize a preselected launch tag. Never send a URL or arbitrary query values.
  const campaign = visitID && new URLSearchParams(location.search).get("utm_source") === "linkedin"
    ? {source: "linkedin"} : {};
  const publicCardIDs = new Set([
    "opened", "merged", "repos", "months", "comeback", "public-repos", "review-duet", "public",
    "streak", "burst", "weekend", "weekday-quiz", "hours", "timestamp", "quick-merge", "ai-credits",
    "minimalist", "night-shift", "ai-reviews", "ai-approval"
  ]);
  const seenCards = new Set();
  let lastCard;
  let landingSeen = false;
  let entry = "";
  let lastEventAt = 0;
  let pending = null;
  let pendingDuet = null;
  let activeDuet = null;
  let requestedDuet = "";

  function capture(event, properties = {}) {
    if (!visitID) return;
    lastEventAt = Math.max(Date.now(), lastEventAt + 1);
    // Send only explicitly supplied product fields. The capture API needs no browser SDK.
    void fetch(`https://${posthog.region}.i.posthog.com/i/v0/e/`, {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", keepalive: true,
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        api_key: posthog.token, event, distinct_id: visitID, timestamp: new Date(lastEventAt).toISOString(),
        properties: {$process_person_profile: false, $geoip_disable: true, ...campaign, ...properties}
      })
    }).catch(() => {});
  }

  function trackLanding() {
    if (landingSeen) return;
    landingSeen = true;
    capture("recap landing viewed");
  }

  function playback() {
    return {entry, curation: publicRecap?.curation === "imported" ? "imported" : publicRecap?.curation === "browser" ? "browser" : "standard"};
  }

  function trackCuration(outcome) {
    if (["requested", "ready", "cancelled", "failed"].includes(outcome)) {
      capture("browser curation", {outcome});
    }
  }

  if (visitID) {
    onPublicCard = (card, position, totalCards) => {
      if (!publicCardIDs.has(card) || card === lastCard) return;
      // Separate revisits preserve first-view funnels and reveal the actual last card.
      const revisited = seenCards.has(card);
      seenCards.add(card);
      lastCard = card;
      capture(revisited ? "recap card revisited" : "recap card viewed",
        {...playback(), card, position, total_cards: totalCards, cards_seen: seenCards.size});
    };
    // Capture the triggering card before the deck's replay handler changes it.
    $("replay-public").addEventListener("click", () => {
      if (publicRecap) capture("recap replay clicked", playback());
    }, true);
    for (const action of ["download", "copy"]) {
      $(action).addEventListener("click", () => {
        if (publicRecap && publicCardIDs.has(cards[index].id)) {
          capture(`png ${action} clicked`, {...playback(), card: cards[index].id});
        }
      });
    }
    $("coffee-support")?.querySelector("a")?.addEventListener("click", () => {
      if (publicRecap) capture("support clicked", playback());
    });
    for (const link of document.querySelectorAll(".project-link")) {
      link.addEventListener("click", () => capture("project link clicked"));
    }
  }

  function githubLogin(value) {
    const login = value.trim().replace(/^@/, "");
    return /^(?!.*--)[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(login) ? login : "";
  }

  function mention(login) {
    const link = githubProfile(document.createElement("a"), login);
    link.textContent = `@${login}`;
    return link;
  }

  function cardURL(login, year, partner, cut) {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    if (login) {
      url.searchParams.set("u", login.toLowerCase());
      url.searchParams.set("y", String(year));
      if (partner) url.searchParams.set("duet", partner.toLowerCase());
      if (cut) url.searchParams.set("cut", cut.join("."));
    }
    return url;
  }

  // Plain composer links keep social scripts and pixels off the recap page.
  // No @mentions in draft text: GitHub names may belong to someone else there.
  const destinations = {
    linkedin: url => `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
    facebook: url => `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    x: (url, text) => `https://x.com/intent/tweet?text=${text}&url=${url}`,
    threads: (url, text) => `https://www.threads.com/intent/post?text=${text}&url=${url}`,
    bluesky: (url, text) => `https://bsky.app/intent/compose?text=${text}%0A${url}`,
    mastodon: (url, text) => `https://share.joinmastodon.org/#text=${text}%0A${url}`
  };
  function refreshDraft() {
    const url = encodeURIComponent(shareInput.value);
    const text = encodeURIComponent(draft.value.trim());
    for (const [network, compose] of Object.entries(destinations)) {
      $("share-" + network).href = compose(url, text);
    }
    postStatus.textContent = "";
  }

  async function copyCaption() {
    linkStatus.textContent = "";
    const value = draft.value.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      postStatus.textContent = "Caption copied. Paste it into your post.";
    } catch {
      draft.select();
      postStatus.textContent = "Copy the selected caption and paste it into your post.";
    }
  }

  draft.addEventListener("input", refreshDraft);
  $("copy-caption").addEventListener("click", copyCaption);
  for (const network of Object.keys(destinations)) {
    $("share-" + network).addEventListener("click", () => {
      // Keep the anchor's native user gesture. Waiting for the clipboard
      // before opening a tab can trigger the browser's popup blocker.
      if (network === "linkedin" || network === "facebook") void copyCaption();
      const fields = {...playback(), network};
      capture("share link clicked", fields);
      capture("share link result", {...fields, outcome: "social"});
    });
  }

  // Keep a single set of exports. Private decks never load this script.
  const tools = document.querySelector(".exports");
  const files = $("file-options");
  function placeExports(hosted) {
    tools.hidden = hosted;
    files.open = false;
    if (hosted) {
      $("make-yours").after($("view-text"));
      composer.append(files);
    } else {
      tools.append($("view-text"), files);
    }
  }
  $("share-public").onclick = () => {
    setAutoplay(false);
    capture("share sheet opened", playback());
    $("networks").open = false;
    $("native-link").hidden = !(navigator.share && navigator.canShare?.({url:shareInput.value}));
    files.open = false;
    shareInput.hidden = true;
    postStatus.textContent = linkStatus.textContent = $("export-status").textContent = "";
    composer.showModal();
    composer.scrollTop = 0;
  };
  window.addEventListener("pagehide", () => composer.close());

  function updateShareLinks(rec) {
    const canonical = cardURL(rec.login, rec.year, rec.partner, rec.cut);
    const title = rec.cards.at(-1).title;
    const slug = document.querySelector('meta[name="yid-story-previews"]') &&
      Object.hasOwn(storyPreviews, title) && storyPreviews[title][0];
    // Short links point only to the public player. A typed username alone
    // is a landing page, while the year path opens the recap immediately.
    const branded = (canonical.origin === "https://yearenddiff.dev" ||
      (canonical.origin === "https://nimbleengineer21.github.io" && canonical.pathname.startsWith("/year-end-diff/")));
    const link = branded ? new URL("https://mydiff.dev/" + rec.login + "/" + rec.year + (slug ? "/" + slug : ""))
      : slug ? new URL("share/" + slug + "/", canonical) : canonical;
    link.search = canonical.search;
    if (branded) {
      link.searchParams.delete("u");
      link.searchParams.delete("y");
    }
    shareInput.hidden = true;
    linkStatus.textContent = "";
    shareInput.value = link.href;
    const hosted = ["https:", "http:"].includes(link.protocol);
    $("share-public").hidden = !hosted;
    placeExports(hosted);
    if (!hosted) return;
    preview.href = link.href;
    preview.querySelector("small").textContent = link.host;
    preview.querySelector("strong").textContent = slug ? title + " · Year-End Diff" : "Year-End Diff";
    preview.querySelector("img").src = new URL(slug ? "share/" + slug + "/preview.png" : "social-preview.png",
      canonical).href;
    refreshDraft();
  }

  function initialCaption(rec) {
    const finale = rec.cards.at(-1);
    const hook = finale.focus?.id === "public-repos" ? finale.quip : finale.title === `${rec.year} in diff`
      ? "A year of pull requests, one card at a time."
      : `${finale.quip} Year-End Diff calls that “${finale.title}.”`;
    return `${hook}
What’s your ${rec.year} GitHub story?`;
  }

  class LookupError extends Error {
    constructor(reason, message) {
      super(message);
      this.reason = reason;
    }
  }

  function failureReason(error, signal) {
    if (signal.aborted || error.name === "TimeoutError") return "timeout";
    if (error instanceof LookupError) return error.reason;
    if (error instanceof TypeError) return "network";
    if (error instanceof SyntaxError) return "invalid_response";
    return "unknown";
  }

  async function github(path, signal, budget) {
    if (budget) budget.remaining--;
    const response = await fetch(apiRoot + path, {
      signal, cache: budget ? "no-store" : "default", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { Accept: "application/vnd.github+json" }
    });
    if (budget) {
      // Concurrent searches can finish out of order. Never increase the
      // local allowance based on an older response or a cached page.
      const remaining = response.headers.get("x-ratelimit-remaining");
      if (remaining !== null && /^\d+$/.test(remaining)) {
        budget.remaining = Math.min(budget.remaining, Number(remaining));
      }
      if (response.status === 403 || response.status === 429 || response.headers.has("retry-after")) budget.remaining = 0;
      if (!budget.remaining) {
        const wait = response.headers.get("retry-after");
        const retryAt = /^\d+$/.test(wait) ? Date.now()+Number(wait)*1000 : Date.parse(wait);
        const reset = Number(response.headers.get("x-ratelimit-reset"))*1000;
        budget.retryAt = Math.max(budget.retryAt, Date.now()+60000, retryAt || 0, reset || 0);
      }
    }
    if (response.status === 404 && path.startsWith("/users/")) {
      throw new LookupError("not_found", "GitHub couldn’t find that profile. Check the spelling or try another username.");
    }
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") !== "0" &&
        !response.headers.has("retry-after")) {
      throw new LookupError("denied", "GitHub denied this public request. Try again later.");
    }
    if (response.status === 403 || response.status === 429) {
      throw new LookupError("rate_limit", "GitHub is limiting public requests. Wait a little and try again.");
    }
    if (!response.ok) {
      const error = new LookupError("github", "GitHub didn’t return public activity. Try again in a moment.");
      error.transient = [500,502,503,504].includes(response.status);
      throw error;
    }
    return response.json();
  }

  // One retry per page, at most two per recap. Never append both attempts.
  async function historyPage(path, signal, budget) {
    const attempt = () => github(path, AbortSignal.any([signal, budget.deadline, AbortSignal.timeout(3000)]), budget);
    let first, failure;
    try {
      first = await attempt();
      if (!first?.incomplete_results || !Array.isArray(first.items)) return first;
    } catch (error) {
      if (!error.transient && !(error instanceof TypeError) && error.name !== "TimeoutError") throw error;
      failure = error;
    }
    const available = () => !signal.aborted && !budget.deadline.aborted &&
      budget.remaining > 2 && budget.retries > 0;
    if (available()) {
      budget.report("GitHub didn’t finish this search. Trying again…");
      await new Promise(resolve => setTimeout(resolve, 350));
      // Another concurrent read may have exhausted the budget while we waited.
      if (available()) {
        budget.retries--;
        try {
          const next = await attempt();
          if (searchTotal(next) !== null && (!first || !next.incomplete_results || next.items.length > first.items.length)) return next;
        } catch (error) {
          if (!first) throw error;
        }
      }
    }
    if (failure) throw failure;
    return first;
  }

  function searchPulls(query, perPage, signal, page = 1, budget) {
    const params = new URLSearchParams({q: query, per_page: String(perPage), sort: "created", order: "desc"});
    if (page > 1) params.set("page", String(page));
    const path = "/search/issues?" + params;
    return budget ? historyPage(path, signal, budget) : github(path, signal);
  }

  function searchTotal(result) {
    if (!result || !Array.isArray(result.items) || !Number.isSafeInteger(result.total_count) ||
        result.total_count < 0 || result.total_count < result.items.length) return null;
    if (result.incomplete_results) return result.items.length ? `≥${decimal.format(result.items.length)}` : null;
    return result.total_count;
  }

  function pullHighlights(items, login, year) {
    const repositories = new Map();
    const datesByRepo = new Map();
    const months = Array(12).fill(0);
    let outside = 0;
    let comeback = null;
    for (const item of items) {
      const match = repoURL.exec(item?.repository_url);
      const opened = new Date(item?.created_at);
      const validDate = opened.getUTCFullYear() === year;
      if (validDate) months[opened.getUTCMonth()]++;
      if (match) {
        const key = `${match[1]}/${match[2]}`.toLowerCase();
        if (!repositories.has(key) && match[1].toLowerCase() !== login.toLowerCase()) outside++;
        const [, count] = repositories.get(key) ?? ["", 0];
        repositories.set(key, [`${match[1]}/${match[2]}`, count + 1]);
        if (validDate) {
          const day = Math.floor(opened.getTime() / 86400000);
          const next = datesByRepo.get(key);
          const gap = next - day;
          if (gap >= 90 && (!comeback || gap > comeback.days)) {
            comeback = {repo: repositories.get(key)[0], days: gap, dates: [day,next].map(d =>
              new Date(d*86400000).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"}))};
          }
          // The search returns newest openings first.
          datesByRepo.set(key, day);
        }
      }
    }
    const ranked = [...repositories.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return {ranked, outside, months, comeback};
  }

  function reviewPaths(items, author, limit, perPage = 30) {
    const paths = new Set();
    for (const item of items) {
      const repo = repoURL.exec(item?.repository_url);
      if (!repo || repo[2] === "." || repo[2] === ".." || typeof item?.user?.login !== "string" ||
          item.user.login.toLowerCase() !== author.toLowerCase() ||
          !Number.isSafeInteger(item.number) || item.number < 1) continue;
      paths.add(`/repos/${repo[1]}/${repo[2]}/pulls/${item.number}/reviews?per_page=${perPage}`);
      if (paths.size >= limit) break;
    }
    return [...paths];
  }

  async function reviewCounts(paths, year, signal) {
    const results = await Promise.allSettled(paths.map(path => github(path, signal)));
    signal.throwIfAborted();
    const counts = new Map();
    const errors = [];
    for (const result of results) {
      if (result.status === "rejected") {
        errors.push(result.reason);
        continue;
      }
      if (!Array.isArray(result.value)) {
        errors.push(new LookupError("invalid_response", "GitHub didn’t return public review records."));
        continue;
      }
      const reviewers = new Map();
      for (const review of result.value) {
        if (review?.user?.type !== "User" || typeof review.user.login !== "string" ||
            !reviewStates.has(review.state) || new Date(review.submitted_at).getUTCFullYear() !== year) continue;
        const login = githubLogin(review.user.login);
        if (login) reviewers.set(login.toLowerCase(), login);
      }
      // Count PRs reviewed by each account, once per PR even after re-review.
      for (const [key, login] of reviewers) {
        counts.set(key, {login, count: (counts.get(key)?.count ?? 0) + 1});
      }
    }
    return {counts, errors};
  }

  async function sampledReviews(author, reviewer, year, limit, signal) {
    const query = `is:pr author:${author} reviewed-by:${reviewer} created:<=${year}-12-31 updated:>=${year}-01-01`;
    const result = await searchPulls(query, limit, signal);
    if (!Array.isArray(result?.items)) throw new LookupError("invalid_response", "GitHub didn’t return public pull requests.");
    const {counts, errors} = await reviewCounts(reviewPaths(result.items, author, limit), year, signal);
    return {count: counts.get(reviewer.toLowerCase())?.count ?? 0, errors};
  }

  async function findReviewDuet(rec, partner, signal) {
    if (partner) {
      const [incoming, outgoing] = await Promise.all([
        sampledReviews(rec.login, partner, rec.year, duetSampleSize, signal),
        sampledReviews(partner, rec.login, rec.year, duetSampleSize, signal)
      ]);
      if (incoming.count && outgoing.count) return {partner, given: outgoing.count, received: incoming.count};
      const error = [...incoming.errors, ...outgoing.errors][0];
      if (error) throw error;
      return null;
    }
    const inbound = await reviewCounts(rec.duetPulls, rec.year, signal);
    inbound.counts.delete(rec.login.toLowerCase());
    const candidates = [...inbound.counts.values()]
      .sort((a, b) => b.count - a.count || a.login.localeCompare(b.login)).slice(0, 2);
    const reciprocal = await Promise.allSettled(candidates.map(async peer => {
      const outbound = await sampledReviews(peer.login, rec.login, rec.year, 2, signal);
      if (!outbound.count && outbound.errors.length) throw outbound.errors[0];
      return outbound.count ? {partner: peer.login, given: outbound.count, received: peer.count} : null;
    }));
    signal.throwIfAborted();
    const matches = reciprocal.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
    matches.sort((a, b) => Math.min(b.given, b.received) - Math.min(a.given, a.received) ||
      (b.given + b.received) - (a.given + a.received) || a.partner.localeCompare(b.partner));
    if (matches.length) return matches[0];
    const error = reciprocal.find(result => result.status === "rejected")?.reason ?? inbound.errors[0];
    if (error) throw error;
    return null;
  }

  function creditCards(pulls, commits, login, year) {
    const seen = new Set();
    const matches = new Set();
    const counts = [0, 0, 0];
    const scanned = [0, 0, 0];
    let overnight = 0, blank = 0;
    function check(key, kind, value, author, date, repoID) {
      const at = new Date(githubTime(date));
      if (!key || typeof value !== "string" || typeof author !== "string" ||
          author.toLowerCase() !== login.toLowerCase() || at.getUTCFullYear() !== year) return;
      // GitHub counts a SHA in each repo where it appears. Verify coverage
      // per repository, but count each commit only once for attribution.
      if (kind !== 0) matches.add(`${repoID ?? ""}/${key}`);
      if (seen.has(key)) return;
      seen.add(key);
      scanned[kind]++;
      if (kind === 0 && !value.trim()) blank++;
      if (!hasCredit(value)) return;
      counts[kind]++;
      if (kind !== 0 && at.getUTCHours() < 6) overnight++;
    }
    for (const pr of pulls) {
      // GitHub uses null for an empty description. An absent field is unknown.
      check(pr?.id, 0, pr?.body === null ? "" : pr?.body, pr?.user?.login, pr?.created_at);
    }
    for (const item of commits) {
      if (!Array.isArray(item?.parents)) continue;
      const kind = item.parents.length > 1 ? 1 : 2;
      check(item?.sha, kind, item?.commit?.message, item?.author?.login, item?.commit?.author?.date, item?.repository?.id);
    }
    return {stories: creditStories({counts, scanned, blank, overnight}), descriptions: scanned[0], checked: matches.size, unique: scanned[1] + scanned[2]};
  }

  // Fetch one page of each search first. Alternate older pages so that
  // a large PR history cannot starve commits or vice versa. Keep two
  // searches for a Review Duet. Annual totals always come from page one.
  async function publicHistory(login, period, signal, report) {
    const budget = {remaining: 10, retries: 2, report, deadline: AbortSignal.timeout(8500), retryAt: 0};
    const query = `is:pr author:${login} created:${period}`;
    const params = new URLSearchParams({q: `author:${login} author-date:${period}`,
      sort: "author-date", order: "desc", per_page: String(searchPageSize)});
    const deadline = budget.deadline;
    const commits = {items: [], total: null, notice: ""};
    async function readCommits(page) {
      if (page > 1) params.set("page", String(page));
      try {
        const data = await historyPage("/search/commits?" + params, signal, budget);
        if (!Array.isArray(data?.items)) throw new LookupError("invalid_response", "Missing commits");
        if (data.incomplete_results) {
          commits.items.push(...data.items);
          commits.notice = "GitHub returned partial commit results.";
          return false;
        }
        const total = searchTotal(data);
        if (page === 1) commits.total = total;
        if (total !== commits.total) {
          commits.notice = "GitHub’s commit count changed during the search.";
          return false;
        }
        commits.items.push(...data.items);
        if (total === null || commits.items.length >= total) return false;
        if (data.items.length !== searchPageSize) {
          commits.notice = "GitHub returned partial commit results.";
          return false;
        }
        return true;
      } catch (error) {
        commits.notice = commitWarning(error, deadline);
        return false;
      }
    }
    const [[opened, merged], more] = await Promise.all([
      Promise.allSettled([
        searchPulls(query, searchPageSize, signal, 1, budget),
        searchPulls(`is:pr is:merged author:${login} merged:${period}`, 1, signal, 1, budget)
      ]), readCommits(1)
    ]);
    const first = opened.value;
    const total = searchTotal(first);
    const complete = () => first.items.length === total;
    let morePRs = Number.isInteger(total) && !complete() && first.items.length === searchPageSize;
    let moreCommits = more;
    const seen = new Set(Array.isArray(first?.items) ? first.items.map(pr => pr?.id) : []);
    let prPage = 1, commitPage = 1;
    while ((morePRs || moreCommits) && budget.remaining > 2 && !signal.aborted && !deadline.aborted) {
      if (morePRs) {
        report(`Reading PRs… ${decimal.format(first.items.length)} of ${decimal.format(total)} results`);
        try {
          const next = await searchPulls(query, searchPageSize,
            signal, ++prPage, budget);
          const expected = Math.min(searchPageSize, total - first.items.length);
          const partialPage = next?.incomplete_results && next.total_count === total &&
            Array.isArray(next.items) && next.items.length <= expected;
          if (!partialPage && (searchTotal(next) !== total || next.items.length !== expected)) {
            morePRs = false;
          } else {
            if (partialPage) {
              first.samplePartial = true;
              morePRs = false;
            }
            for (const pr of next.items) {
              if (pr?.id == null || seen.has(pr.id)) { morePRs = false; continue; }
              first.items.push(pr);
              seen.add(pr.id);
            }
            morePRs = morePRs && !complete();
          }
        } catch { morePRs = false; }
      }
      if (moreCommits && budget.remaining > 2 && !deadline.aborted && !signal.aborted) {
        report(`Reading commits… ${decimal.format(commits.items.length)} of ${decimal.format(commits.total)} results`);
        moreCommits = await readCommits(++commitPage);
      }
    }
    if (Number.isInteger(total) && !complete()) first.samplePartial = true;
    if (moreCommits) commits.notice = deadline.aborted || signal.aborted ?
      "Commit search timed out." : "Stopped early to stay within GitHub’s search limit.";
    return {opened, merged, commits, retryAt: budget.retryAt};
  }

  // A failed CORS check and an offline connection both reject fetch with
  // TypeError. A browser cannot tell us the HTTP status in that case.
  function commitWarning(error, signal) {
    switch (failureReason(error, signal)) {
      case "rate_limit": return "GitHub limited commit searches.";
      case "denied": return "GitHub denied the commit search.";
      case "timeout": return "Commit search timed out.";
      case "network": return "The browser couldn’t read commit results.";
      case "invalid_response": return "Invalid commit search response.";
      default: return "Commit search unavailable.";
    }
  }

  function makeStory({profile, year, opened, pullCount, mergedCount, partial, commits}) {
    const ids = new Set();
    const sample = pullCount === null ? [] : (opened?.items ?? []).filter(pr => {
      if (!pr || (pr.user?.login && String(pr.user.login).toLowerCase() !== profile.login.toLowerCase())) return false;
      if (pr.id == null) return true;
      if (ids.has(pr.id)) return false;
      ids.add(pr.id);
      return true;
    });
    const allOpenings = pullCount === sample.length;
    const {ranked, outside, months, comeback} = pullHighlights(sample, profile.login, year);
    const sampleLabel = allOpenings ? "Public pull requests opened" : `Sample of ${sample.length} recent public PRs`;
    const cards = [];
    const items = [];
    if (pullCount !== null) {
      items.push(["Public PRs opened", pullCount]);
      if (pullCount !== 0) {
        cards.push({id: "opened", layout: "metric", title: "Changes you put forward", value: pullCount,
          unit: "Public PRs you opened this year", theme: 0, motif: 0});
      }
    }
    if (mergedCount !== null) {
      items.push(["Public PRs merged", mergedCount]);
      if (mergedCount !== 0) {
        cards.push({id: "merged", layout: "metric", title: "Across the finish line", value: mergedCount,
          unit: "Your public PRs that merged this year", theme: 5, motif: 7});
      }
    }
    if (ranked.length) {
      cards.push({id: "repos", layout: "bars", title: "Where your work landed", items: ranked.slice(0, 4),
        unit: sampleLabel, theme: 2, motif: 4});
    }
    const validDates = months.reduce((total, count) => total + count, 0);
    if (months.filter(count => count > 0).length > 1) {
      cards.push({id: "months", layout: "hist", title: "The rhythm of your year", bins: months,
        unit: allOpenings && validDates === sample.length ? "Public PR openings by month (UTC)" :
          `Month opened for ${validDates} sampled public PRs (UTC)`, theme: 4, motif: 2});
    }
    if (comeback && !opened.incomplete_results) {
      cards.push({id: "comeback", layout: "metric", title: "Back in the rotation", value: comeback.days, dates: comeback.dates,
        unit: `Days between observed public PRs in ${comeback.repo}`, theme: 1, motif: 6});
    }
    if (outside) {
      const allReposKnown = allOpenings && ranked.reduce((total, [, count]) => total + count, 0) === sample.length;
      items.push(["Other owners’ repos", allReposKnown ? outside : `≥${decimal.format(outside)}`]);
    }
    if (!cards.length && Number.isSafeInteger(profile.public_repos) && profile.public_repos >= 0) {
      cards.push({id: "public-repos", layout: "metric", title: "What’s out in the open", value: profile.public_repos,
        unit: "Public repos currently on your GitHub profile", theme: 2, motif: 4});
    }
    cards.push({
      id: "public", layout: "share", items, title: `${year} in diff`, theme: 3, motif: 5,
      unit: partial ? "Available public GitHub results" : "Public activity found by GitHub search"
    });
    const {stories, descriptions, checked, unique} = creditCards(sample, commits, profile.login, year);
    cards.splice(-1, 0, ...stories);
    const variety = publicStoryVariety(sample, profile.login, year);
    cards.splice(cards.length - 1, 0, ...variety.cards);
    return {sampled: sample.length, descriptions, checked, unique, cards: personalizePublicStory(cards, {...variety.facts, ranked, outside, months, allOpenings, partial})};
  }

  async function loadPublicRecap(login, year, signal) {
    const report = message => {
      if (pending?.signal !== signal || signal.aborted) return;
      if (publicRecap) $("retry-status").textContent = message;
      else activity.update(message);
    };
    const profile = await github(`/users/${encodeURIComponent(login)}`, signal);
    const canonical = typeof profile?.login === "string" ? githubLogin(profile.login) : "";
    if (!canonical || profile.type === "Organization") {
      throw new LookupError(profile?.type === "Organization" ? "organization" : "invalid_response",
        "Enter a personal GitHub username to make a card.");
    }
    report("Reading pull requests and commits…");
    const period = `${year}-01-01..${year}-12-31`;
    const {opened, merged, commits, retryAt} = await publicHistory(canonical, period, signal, report);
    const pullCount = searchTotal(opened.value);
    const mergedCount = searchTotal(merged.value);
    if (pullCount === null && mergedCount === null) {
      const rejection = [opened, merged].find(result => result.status === "rejected");
      const error = rejection?.reason ?? new LookupError("invalid_response", "GitHub didn’t return enough public activity. Try again in a moment.");
      error.retryAt = retryAt;
      throw error;
    }
    const partial = pullCount === null || mergedCount === null ||
      Boolean(opened.value?.incomplete_results || merged.value?.incomplete_results);
    const duetItems = [opened.value, merged.value].flatMap(value => Array.isArray(value?.items) ? value.items : []);
    const {cards, sampled, descriptions, checked, unique} = makeStory({profile, year, opened: opened.value, pullCount, mergedCount, partial, commits: commits.items});
    const openingsPartial = sampled !== pullCount || Boolean(opened.value?.samplePartial || opened.value?.incomplete_results);
    const commitNotice = commits.notice || (commits.total !== null && checked !== commits.total ?
      "Some commit results were duplicates or couldn’t be verified." : "");
    const commitCoverage = commits.total === null ?
      (checked ? `Checked ${decimal.format(unique)} unique public commits.` : "") :
      `Checked ${decimal.format(checked)} of ${decimal.format(commits.total)} public commit results.` +
      (checked > unique ? ` Counted ${decimal.format(unique)} unique commits across repositories.` : "");
    const credits = cards.find(card => card.id === "ai-credits");
    if (credits && (openingsPartial || commitNotice)) {
      const notice = openingsPartial && commitNotice ? "PR and commit search incomplete." :
        commitNotice || "PR search incomplete.";
      credits.quip = notice + " Credits can be left out.";
    }
    return {
      login: canonical, year, partial, openingsPartial, commitNotice, commitCoverage, cards,
      retryAt: Math.max(retryAt, Date.now()+60000), checked, sampled,
      historyLabel: Number.isInteger(pullCount) ? `${sampled} of ${pullCount} PRs` : `${sampled} PRs sampled`,
      prCoverage: Number.isInteger(pullCount)
        ? `Checked ${descriptions} of ${pullCount} PR descriptions.`
        : `Checked ${descriptions} PR descriptions. The annual PR count is unavailable.`,
      duetPulls: reviewPaths(duetItems, canonical, duetSampleSize)
    };
  }

  function setBusy(busy, shared) {
    // Keep the live status outside the busy controls so it announces updates.
    form.querySelector(".public-field").setAttribute("aria-busy", String(busy));
    player.setAttribute("aria-busy", String(busy));
    shell.classList.toggle("loading-shared", busy && shared);
    $("create-card").disabled = busy;
    $("create-card").textContent = busy ? "Building…" : "Make my recap";
    if (busy && !publicRecap) activity.start("Checking GitHub profile…");
    else activity.stop();
  }

  function accountHelp(lead) {
    const hosted = document.querySelector("#public-entry .private-option a");
    formStatus.textContent = lead;
    if (hosted) {
      const local = document.querySelector("#public-entry .project-link").cloneNode(false);
      local.removeAttribute("class");
      local.removeAttribute("aria-label");
      local.textContent = "run locally";
      formStatus.append(" Select Include private repos for the GitHub App or ", local, ".");
    } else {
      formStatus.append(" Run locally with the GitHub CLI signed in to your work account.");
    }
  }

  // Static mirrors cannot vary HTTP headers by query. Mark personalized
  // URLs before lookup (including failed lookups) and on history changes.
  const recapRobots = document.createElement("meta");
  recapRobots.name = "robots";
  recapRobots.content = "noindex";
  function syncRecapIndexing() {
    const params = new URLSearchParams(location.search);
    if (params.has("u") || params.has("duet") || params.has("cut")) document.head.append(recapRobots);
    else recapRobots.remove();
  }

  function showLookup() {
    syncRecapIndexing();
    dialog.close();
    manual.disabled = false;
    pendingRemix?.abort();
    pendingRemix = null;
    remixButton.disabled = false;
    pending?.abort();
    pending = null;
    pendingAIReviews?.abort();
    pendingAIReviews = null;
    aiReviews = [];
    aiReviewButton.disabled = false;
    aiReviewButton.removeAttribute("aria-busy");
    aiReviewButton.textContent = "Find AI-linked reviews";
    aiReviewStatus.textContent = "";
    pendingDuet?.abort();
    pendingDuet = null;
    activeDuet = null;
    requestedDuet = "";
    duetButton.hidden = true;
    duetButton.disabled = false;
    duetButton.removeAttribute("aria-busy");
    duetButton.textContent = "Find a review duet";
    showDuetStatus("");
    setBusy(false, false);
    shell.classList.remove("showing-public");
    $("public-entry").hidden = false;
    $("public-result-intro").hidden = true;
    composer.close();
    placeExports(false);
    $("public-actions").hidden = true;
    shareInput.hidden = true;
    document.title = defaultTitle;
    $("source").textContent = "";
    formStatus.textContent = "";
    if (publicRecap) {
      draft.value = "";
      publicRecap = null;
      answers.clear();
    }
    player.classList.remove("playing");
    $("extras").open = false;
    const sample = highlights.findIndex(c => c.id === "repo_comeback");
    setStory(highlights, Math.max(0,sample));
  }

  function showPublic(rec, shared, partner) {
    syncRecapIndexing();
    publicRecap = rec;
    draft.value = initialCaption(rec);
    entry = shared ? "shared" : "created";
    $("make-yours").textContent = shared ? "Make yours" : "New recap";
    $("make-yours").classList.toggle("primary", shared);
    actions.classList.toggle("recipient", shared);
    requestedDuet = partner ?? "";
    shell.classList.add("showing-public");
    $("public-entry").hidden = true;
    $("public-result-intro").hidden = false;
    $("public-actions").hidden = false;
    document.title = `@${rec.login} · ${rec.year} · Year-End Diff`;
    if (rec.partial) {
      $("public-details").textContent = "GitHub returned partial public results. Some activity may be missing.";
    } else {
      $("public-details").replaceChildren(mention(rec.login),
        ` · ${rec.year} · Refreshes from public GitHub data.`);
    }
    actions.querySelector(".ai-evidence summary").textContent =
      (rec.partial || rec.openingsPartial || rec.commitNotice ? "Partial history" : "History") + " · " + rec.historyLabel + " · AI credits";
    $("commit-coverage").textContent = [
      rec.openingsPartial && "PR sampling was incomplete.",
      rec.commitNotice,
      rec.commitCoverage,
      rec.prCoverage,
      (rec.openingsPartial || rec.commitNotice) && "Some credits may be missing."
    ].filter(Boolean).join(" ");
    $("retry-history").hidden = !(rec.partial || rec.openingsPartial || rec.commitNotice);
    $("retry-history").disabled = false;
    $("retry-status").textContent = $("retry-history").hidden ? "" :
      "To stay within GitHub’s limits, wait at least a minute before refreshing.";
    capture("recap ready", {...playback(), partial: rec.partial});
    presentRecap(rec, shared);
    duetButton.hidden = !rec.duetPulls.length && !partner;
    if (partner) openDuet(partner);
    if (!shared) focusDeck();
  }

  function presentRecap(rec, shared) {
    seenCards.clear();
    lastCard = undefined;
    answers.clear();
    updateShareLinks(rec);
    const source = rec.curation === "imported" ? "Imported picks" : rec.captioned ? "On-device AI" :
      rec.cut ? "Three highlights" : publicProfileLink(document.createElement("a"), rec.login);
    $("source").replaceChildren(source);
    $("public-result-heading").textContent = `${rec.year} in diff.`;
    if (shared) {
      $("public-result-copy").replaceChildren("Replay ", mention(rec.login),
        `’s public ${rec.cut ? "highlights" : "recap"} or make your own.`);
    } else {
      $("public-result-copy").textContent = rec.cut
        ? "Here are your three highlights. Share this mix or return to the full recap."
        : "Your public GitHub recap.";
    }
    const story = playbackCards(rec);
    setStory(story, shared ? story.length - 1 : 0);
    offerRemix(rec);
  }

  async function offerRemix(rec) {
    remixStatus.textContent = "";
    remixButton.hidden = true;
    manual.hidden = Boolean(rec.cut) || numericCardFacts(rec.cards).length < 4;
    if (rec.cut) {
      $("extras").open = true;
      remixButton.hidden = false;
      remixButton.textContent = "Play full recap";
      if (rec.captioned) remixStatus.textContent =
        "AI captions appear here and in downloaded cards. Shared links replay the picks with the original captions.";
      return;
    }
    if (!window.isSecureContext || !window.LanguageModel ||
        numericCardFacts(rec.cards).length < 4) return;
    try {
      const state = await window.LanguageModel.availability(remixOptions);
      if (rec !== publicRecap || !["available", "downloadable", "downloading"].includes(state)) return;
      remixButton.hidden = false;
      remixButton.textContent = state === "downloadable" ? "Download model & remix" : "Remix with local AI";
      remixStatus.textContent = "Pick three highlights and write playful captions using AI on this device." +
        (state === "available" ? "" : " The first model download can take several GB.");
    } catch {
      // Browser policy or hardware may prevent on-device AI.
    }
  }

  manual.addEventListener("click", () => {
    if (!publicRecap || pendingAIReviews || pendingRemix || pendingDuet || manual.hidden) return;
    setAutoplay(false);
    promptField.value = editPrompt(numericCardFacts(publicRecap.cards));
    dialog.showModal();
  });

  $("open-chat").addEventListener("click", async () => {
    const rec = publicRecap;
    try {
      await navigator.clipboard.writeText(promptField.value);
      if (dialog.open && rec === publicRecap) $("copy-result").textContent = "Copied. Paste into a new chat, then copy the reply.";
    } catch {
      if (!dialog.open || rec !== publicRecap) return;
      dialog.querySelector("details").open = true;
      promptField.select();
      $("copy-result").textContent = "Copy the selected prompt manually, then paste it into chat.";
    }
  });

  $("close-handoff").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    promptField.value = reply.value = $("copy-result").textContent = $("reply-result").textContent = "";
    dialog.querySelector("details").open = false;
  });
  $("apply-picks").onclick = () => {
    const edit = readEdit(publicRecap.cards, reply.value);
    if (!edit) {
      $("reply-result").textContent = "Paste the full JSON array with three different card IDs from this recap and their captions.";
      reply.focus();
      return;
    }
    dialog.close();
    switchCut(publicRecap, edit, "imported");
  };

  function switchCut(rec, edit, source = "browser") {
    const original = rec.original ?? rec.cards;
    publicRecap = {...rec, cards: edit?.highlights ?? original, original, cut: edit?.picks,
      captioned: edit?.captioned ?? false, curation: edit ? source : "standard"};
    presentRecap(publicRecap, false);
    if (location.protocol !== "file:") history.replaceState(null, "", cardURL(publicRecap.login, publicRecap.year, publicRecap.partner, publicRecap.cut));
    focusDeck();
  }

  remixButton.addEventListener("click", async () => {
    if (pendingRemix) {
      pendingRemix.abort();
      return;
    }
    const rec = publicRecap;
    if (!rec || pendingAIReviews || pendingDuet) return;
    if (rec.cut) return switchCut(rec, null);
    const controller = new AbortController();
    pendingRemix = controller;
    aiReviewButton.disabled = manual.disabled = duetButton.disabled = true;
    const retryLabel = remixButton.textContent;
    remixButton.textContent = "Cancel remix";
    remixStatus.textContent = "Preparing the model on this device…";
    trackCuration("requested");
    // Chrome may need several GB on the first run. Give inference its own
    // deadline only after the browser hands us a usable session.
    const expire = () => controller.abort(new DOMException("Timed out", "TimeoutError"));
    let preparing = true;
    let timeout = setTimeout(expire, 15 * 60_000);
    try {
      const edit = await choosePublicCut(window.LanguageModel, rec.cards, controller.signal, percent => {
        if (pendingRemix !== controller) return;
        if (percent === 100) {
          preparing = false;
          clearTimeout(timeout);
          timeout = setTimeout(expire, 60_000);
          remixStatus.textContent = "Choosing highlights and writing captions…";
        } else {
          remixStatus.textContent = `Downloading the model… ${percent}%`;
        }
      });
      if (pendingRemix !== controller) return;
      trackCuration("ready");
      switchCut(rec, edit);
    } catch {
      if (pendingRemix !== controller) return;
      const cancelled = controller.signal.reason?.name === "AbortError";
      trackCuration(cancelled ? "cancelled" : "failed");
      remixButton.textContent = retryLabel;
      remixStatus.textContent = cancelled ? "Remix cancelled." :
        preparing && controller.signal.reason?.name === "TimeoutError" ?
          "Model setup took too long. Try the remix again when the download finishes." :
          "Local AI couldn’t finish. Your full recap is still here.";
    } finally {
      clearTimeout(timeout);
      if (pendingRemix === controller) {
        pendingRemix = null;
        aiReviewButton.disabled = manual.disabled = duetButton.disabled = false;
      }
    }
  });

  // Only recognized coding app logins with GitHub's Bot type are evidence.
  function reviewCandidates(items, viewer, year) {
    const candidates = new Map();
    for (const pr of items.slice(0, reviewSampleSize)) {
      const author = pr?.user?.login;
      if (!pr?.pull_request || typeof author !== "string" || !author || author.toLowerCase() === viewer.toLowerCase()) continue;
      const app = pr.user.type === "Bot" && codingApp.test(author);
      if (!app && !(pr.user.type === "User" && hasCredit(pr.body))) continue;
      const opened = githubTime(pr.created_at);
      if (!Number.isFinite(opened) || opened >= Date.UTC(year + 1, 0)) continue;
      const [path] = reviewPaths([pr], author, 1, 100);
      if (path) candidates.set(path.toLowerCase(), {path, opened, app});
      if (candidates.size === 5) break;
    }
    return [...candidates.values()];
  }

  async function findAIReviews({login, year}, signal) {
    const query = `is:pr is:public reviewed-by:${login} -author:${login} created:<=${year}-12-31 updated:>=${year}-01-01`;
    const result = await searchPulls(query, reviewSampleSize, signal);
    if (!Array.isArray(result?.items)) throw new Error("Missing PRs");
    const candidates = reviewCandidates(result.items, login, year);
    const responses = await Promise.allSettled(candidates.map(({path}) => github(path, signal)));
    const times = [];
    let apps = 0, credited = 0;
    let partial = Boolean(result.incomplete_results);
    for (const [i, response] of responses.entries()) {
      const {opened, app} = candidates[i];
      if (!Array.isArray(response.value)) {
        partial = true;
        continue;
      }
      const reviews = response.value;
      if (reviews.length >= 100) partial = true;
      let firstApproval = Infinity;
      let reviewed = false;
      for (const review of reviews) {
        if (review?.user?.type !== "User" || typeof review.user.login !== "string" ||
            review.user.login.toLowerCase() !== login.toLowerCase() || !reviewStates.has(review.state)) continue;
        const at = githubTime(review.submitted_at);
        if (!Number.isFinite(at) || at < opened) continue;
        if (new Date(at).getUTCFullYear() === year) reviewed = true;
        if (review.state === "APPROVED") firstApproval = Math.min(firstApproval, at);
      }
      if (!reviewed) continue;
      if (app) apps++;
      else credited++;
      // Time to approval includes time waiting in the queue. Never infer reading time.
      if (reviews.length < 100 && new Date(firstApproval).getUTCFullYear() === year) {
        times.push((firstApproval - opened) / 1000);
      }
    }
    const found = [];
    if (apps + credited) {
      const evidence = [apps && `${apps} by coding apps`, credited && `${credited} with AI credits`].filter(Boolean);
      found.push({id: "ai-reviews", layout: "metric", title: "Trust, but Verify", value: apps + credited,
        unit: "Sampled public PRs you reviewed this year", quip: evidence.join(" · ") + ". Repeat reviews count once.",
        theme: 2, motif: 22});
    }
    if (times.length >= 3) {
      times.sort((a, b) => a - b);
      const mid = Math.floor(times.length / 2);
      const seconds = (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2;
      const value = seconds < 60 ? Math.round(seconds) + " sec" : seconds < 3600 ? Math.round(seconds / 60) + " min" :
        seconds < 86400 ? Math.round(seconds / 3600) + " hr" : Math.round(seconds / 86400) + " d";
      found.push({id: "ai-approval", layout: "metric", title: "Time to first approval",
        value, unit: `Median from opening to your first approval on ${times.length} sampled AI-linked PRs`,
        quip: "The clock includes waiting. Your reading speed remains a mystery.", theme: 0, motif: 23});
    }
    return {found, partial};
  }

  // Optional cards stay out of the share URL, cached recap and AI prompts.
  function playbackCards(rec) {
    return [...rec.cards.slice(0, -1), ...aiReviews, ...(activeDuet ? [activeDuet] : []), rec.cards.at(-1)];
  }

  aiReviewButton.addEventListener("click", async () => {
    if (!publicRecap || pendingAIReviews || pendingDuet || pendingRemix) return;
    if (aiReviews.length) {
      show(cards.indexOf(aiReviews[0]));
      focusDeck();
      return;
    }
    const rec = publicRecap;
    const current = cards[index];
    const controller = new AbortController();
    pendingAIReviews = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    remixButton.disabled = manual.disabled = duetButton.disabled = aiReviewButton.disabled = true;
    aiReviewButton.setAttribute("aria-busy", "true");
    aiReviewStatus.textContent = "Checking up to five public PRs for reviews you submitted…";
    try {
      const {found, partial} = await findAIReviews(rec, controller.signal);
      if (pendingAIReviews !== controller || publicRecap !== rec) return;
      if (!found.length) {
        aiReviewStatus.textContent = partial ? "GitHub returned incomplete review data. Try again later." :
          "No verified reviews found in this sample. We look for known coding apps and explicit AI credits.";
        return;
      }
      aiReviews = found;
      const story = playbackCards(rec);
      const jump = current === cards[index];
      setStory(story, story.indexOf(jump ? found[0] : cards[index]));
      if (jump) focusDeck();
      aiReviewButton.textContent = "Show AI review cards";
      aiReviewStatus.textContent = (partial ? "Partial results. " : "") +
        "These bonus cards stay in this tab. Download a PNG to share one.";
    } catch (error) {
      if (pendingAIReviews !== controller || publicRecap !== rec) return;
      aiReviewStatus.textContent = error instanceof LookupError ? error.message : "Couldn’t check public reviews. Try again later.";
    } finally {
      clearTimeout(timeout);
      if (pendingAIReviews === controller) {
        pendingAIReviews = null;
        remixButton.disabled = manual.disabled = duetButton.disabled = aiReviewButton.disabled = false;
        aiReviewButton.removeAttribute("aria-busy");
      }
    }
  });

  function showDuetStatus(...parts) {
    duetStatus.replaceChildren(...parts);
  }

  async function openDuet(partner) {
    if (activeDuet) {
      show(cards.indexOf(activeDuet));
      focusDeck();
      return;
    }
    if (!publicRecap || pendingAIReviews || pendingDuet) return;
    const rec = publicRecap;
    const current = cards[index];
    const duet = {...playback(), trigger: partner ? "shared" : "manual"};
    capture("review duet requested", duet);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    pendingDuet = controller;
    remixButton.disabled = true;
    aiReviewButton.disabled = manual.disabled = duetButton.disabled = true;
    duetButton.setAttribute("aria-busy", "true");
    showDuetStatus("Looking for two-way reviews on sampled public PRs…");
    try {
      const result = await findReviewDuet(rec, partner, controller.signal);
      if (pendingDuet !== controller || publicRecap !== rec) return;
      if (!result) {
        capture("review duet result", {...duet, outcome: "none"});
        if (partner) showDuetStatus("No two-way reviews with ", mention(partner), " showed up in the sampled public PRs.");
        else showDuetStatus("No two-way reviews showed up in the sampled public PRs.");
        return;
      }
      const teammate = `@${result.partner}`;
      capture("review duet result", {...duet, outcome: "found"});
      const theme = rec.cards.at(-2)?.theme === 1 ? 2 : 1;
      activeDuet = {
        id: "review-duet", partner: result.partner, layout: "bars", title: "Review Duet",
        items: [[`You reviewed ${teammate}`, result.given], [`${teammate} reviewed yours`, result.received]],
        unit: "Sampled public PRs with a verified review",
        quip: "A second pair of eyes, both ways.", theme, motif: 3
      };
      const story = playbackCards(rec);
      const jump = cards[index] === current;
      setStory(story, jump ? story.length - 2 : story.indexOf(cards[index]));
      if (jump && !partner) focusDeck();
      duetButton.textContent = "Show review duet";
      rec.partner = result.partner;
      updateShareLinks(rec);
      if (location.protocol !== "file:") history.replaceState(null, "", cardURL(publicRecap.login, publicRecap.year, publicRecap.partner, publicRecap.cut));
      if (jump) showDuetStatus("");
      else showDuetStatus("Review Duet with ", mention(result.partner), " is ready.");
    } catch (error) {
      if (pendingDuet !== controller || publicRecap !== rec) return;
      capture("review duet result", {...duet, outcome: "failed", reason: failureReason(error, controller.signal)});
      showDuetStatus(controller.signal.aborted ? "GitHub took too long to verify the duet. Try again." :
        error instanceof TypeError || error instanceof SyntaxError
          ? "Couldn’t verify the public reviews. Try again in a moment."
          : error.message);
    } finally {
      clearTimeout(timeout);
      if (pendingDuet === controller) {
        pendingDuet = null;
        remixButton.disabled = false;
        aiReviewButton.disabled = manual.disabled = duetButton.disabled = false;
        duetButton.removeAttribute("aria-busy");
      }
    }
  }

  $("retry-history").onclick = async () => {
    const previous = publicRecap;
    if (!previous || pending) return;
    if (pendingDuet || pendingAIReviews || pendingRemix) {
      $("retry-status").textContent = "Wait for the current check to finish first.";
      return;
    }
    const status = $("retry-status");
    if (Date.now() < previous.retryAt) {
      status.textContent = "To respect GitHub’s limits, try again in " + Math.ceil((previous.retryAt-Date.now())/1000) + " seconds.";
      return;
    }
    $("retry-history").disabled = true;
    status.textContent = "Checking GitHub for more history…";
    await openPublic(previous.login, previous.year, entry === "shared", requestedDuet, previous.cut, previous);
    $("retry-history").disabled = false;
  };

  async function openPublic(login, year, shared, partner, picks, previous) {
    pending?.abort();
    capture("recap requested", {entry: shared ? "shared" : "created"});
    const controller = new AbortController();
    pending = controller;
    const key = `${login.toLowerCase()}:${year}`;
    const timeout = setTimeout(() => controller.abort(), 12000);
    input.removeAttribute("aria-invalid");
    setBusy(true, shared && !previous);
    try {
      const cached = sessionCards.get(key);
      const rec = cached && cached.until > Date.now() ? cached.rec : await loadPublicRecap(login, year, controller.signal);
      if (pending !== controller) return;
      if (previous && (rec.checked < previous.checked || rec.sampled < previous.sampled ||
          (!previous.partial && rec.partial) || (!previous.commitNotice && rec.commitNotice) ||
          (!previous.openingsPartial && rec.openingsPartial))) {
        previous.retryAt = rec.retryAt;
        $("retry-status").textContent = "GitHub returned less history. Your existing recap is unchanged.";
        return;
      }
      if (!rec.partial && !rec.openingsPartial && !rec.commitNotice && (!cached || cached.until <= Date.now())) {
        if (sessionCards.size >= 10) sessionCards.delete(sessionCards.keys().next().value);
        sessionCards.set(key, {rec, until: Date.now() + 5 * 60 * 1000});
      }
      const cutCards = publicCut(rec.cards, picks);
      const current = cutCards ? {...rec, original: rec.cards, cards: cutCards, cut: picks, curation: "browser"} : {...rec};
      const url = cardURL(rec.login, rec.year, null, current.cut);
      if (location.protocol !== "file:" && url.href !== location.href) {
        if (shared) history.replaceState(null, "", url);
        else history.pushState(null, "", url);
      }
      if (previous) {
        pendingDuet?.abort();
        pendingAIReviews?.abort();
        pendingRemix?.abort();
        activeDuet = null;
        aiReviews = [];
        aiReviewStatus.textContent = "";
        showDuetStatus("");
      }
      showPublic(current, shared, partner);
      if (previous && $("retry-history").hidden) $("retry-status").textContent = "History refreshed.";
    } catch (error) {
      if (pending !== controller) return;
      capture("recap failed", {entry: shared ? "shared" : "created", reason: failureReason(error, controller.signal)});
      activity.stop();
      if (previous) {
        previous.retryAt = Math.max(error.retryAt || 0, Date.now()+60000);
        $("retry-status").textContent = "Couldn’t refresh GitHub history. Your existing recap is unchanged.";
        return;
      }
      if (error.reason === "organization") {
        return accountHelp("That’s an organization. Enter a personal GitHub username.");
      }
      if (error.reason === "not_found") {
        return accountHelp("GitHub couldn’t find that profile. Check the spelling.");
      }
      formStatus.textContent = controller.signal.aborted ? "GitHub took too long to reply. Try again." :
        error instanceof TypeError || error instanceof SyntaxError
          ? "Couldn’t reach GitHub. Check your connection and try again."
          : error.message;
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        setBusy(false, false);
      }
    }
  }

  input.addEventListener("input", () => {
    pending?.abort();
    pending = null;
    setBusy(false, false);
    input.removeAttribute("aria-invalid");
    formStatus.textContent = "";
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (pending) return;
    const login = githubLogin(input.value);
    if (!login) {
      if (input.value.includes("_")) accountHelp("Work account?");
      else formStatus.textContent = "Enter a GitHub username, such as octocat.";
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    openPublic(login, deck.year, false);
  });

  $("make-yours").addEventListener("click", () => {
    capture("make yours clicked", playback());
    if (location.protocol !== "file:") history.pushState(null, "", cardURL());
    showLookup();
    trackLanding();
    input.value = "";
    input.focus();
  });

  duetButton.addEventListener("click", () => openDuet(requestedDuet));

  $("copy-link").onclick = () => sendLink(false);
  $("native-link").onclick = () => sendLink(true);
  async function sendLink(native) {
    linkStatus.textContent = postStatus.textContent = "";
    shareInput.hidden = true;
    const share = playback();
    capture("share link clicked", share);
    const url = shareInput.value;
    try {
      if (native) {
        await navigator.share({url, title: document.title});
        capture("share link result", {...share, outcome: "native"});
      } else {
        await navigator.clipboard.writeText(url);
        capture("share link result", {...share, outcome: "copied"});
        linkStatus.textContent = "Link copied.";
      }
    } catch (error) {
      capture("share link result", {...share, outcome: error.name === "AbortError" ? "cancelled" : "manual"});
      if (error.name === "AbortError") return;
      shareInput.hidden = false;
      shareInput.focus();
      shareInput.select();
      linkStatus.textContent = "Copy the selected link to share the card.";
    }
  }

  function openFromURL() {
    showLookup();
    const params = new URLSearchParams(location.search);
    const raw = params.get("u");
    input.value = raw?.slice(0, 40) ?? "";
    if (raw === null) return trackLanding();
    const login = githubLogin(raw);
    const partner = githubLogin(params.get("duet") ?? "");
    const rawYear = params.get("y") ?? String(deck.year);
    const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : 0;
    if (!login || year < 2009 || year > Math.max(deck.year, new Date().getUTCFullYear())) {
      formStatus.textContent = "This card link is incomplete. Enter a GitHub username to make a new one.";
      trackLanding();
      return;
    }
    const cut = params.get("cut");
    openPublic(login, year, true, partner.toLowerCase() === login.toLowerCase() ? "" : partner,
      cut && cut.length <= 64 ? cut.split(".") : null);
  }

  form.hidden = false;
  window.addEventListener("popstate", openFromURL);
  openFromURL();
})();
