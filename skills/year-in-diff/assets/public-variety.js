"use strict";

// Only use timestamps from the public PR sample. A PR opening says nothing
// about when the author was coding, who reviewed it, or when it shipped.
function publicStoryVariety(items, login, year) {
  const days = new Map();
  const weekdays = Array(7).fill(0);
  const hours = Array(24).fill(0);
  const seen = new Set();
  let sampleSize = 0;
  let quickestMergeSeconds = -1;

  function timestamp(value) {
    // Avoid interpreting dates in the viewer's local time zone.
    if (typeof value !== "string" || !/T\d{2}:\d{2}:\d{2}(?:\.000)?Z$/.test(value)) return null;
    const date = new Date(value);
    if (date.getUTCFullYear() !== year || date.toISOString().slice(0, 19) !== value.slice(0, 19)) return null;
    return date;
  }

  for (const item of items) {
    const opened = timestamp(item?.created_at);
    if (!opened || (item.user?.login && String(item.user.login).toLowerCase() !== login.toLowerCase())) continue;
    if (item.id != null) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    sampleSize++;
    weekdays[opened.getUTCDay()]++;
    hours[opened.getUTCHours()]++;
    const day = Math.floor(opened.getTime() / 86400000);
    days.set(day, (days.get(day) ?? 0) + 1);
    const merged = timestamp(item.pull_request?.merged_at);
    if (merged && merged >= opened) {
      const seconds = (merged - opened) / 1000;
      if (quickestMergeSeconds < 0 || seconds < quickestMergeSeconds) quickestMergeSeconds = seconds;
    }
  }

  const dates = [...days.keys()].sort((a, b) => a - b);
  let streak = 0;
  let run = 0;
  let busiestDay;
  for (const [i, day] of dates.entries()) {
    run = i > 0 && day === dates[i - 1] + 1 ? run + 1 : 1;
    streak = Math.max(streak, run);
    if (days.get(day) >= (days.get(busiestDay) ?? 0)) busiestDay = day;
  }
  const burst = days.get(busiestDay) ?? 0;
  const weekend = weekdays[0] + weekdays[6];
  function uniquePeak(bins) {
    const max = Math.max(...bins);
    const index = bins.indexOf(max);
    return index === bins.lastIndexOf(max) ? index : -1;
  }
  const peakWeekday = uniquePeak(weekdays);
  const peakHour = uniquePeak(hours);
  const facts = {sampleSize, streak, burst, weekend, peakWeekday, peakHour, quickestMergeSeconds};
  const cards = [];
  const dateLabel = day => new Date(day * 86400000).toLocaleDateString("en-US", {
    timeZone: "UTC", month: "short", day: "numeric"
  });

  if (quickestMergeSeconds >= 0 && quickestMergeSeconds <= 3600) {
    cards.push({id: "quick-merge", layout: "metric", title: "Blink and it’s merged",
      value: quickestMergeSeconds,
      unit: `${quickestMergeSeconds === 1 ? "Second" : "Seconds"} from opening to merge on a sampled public PR`,
      quip: quickestMergeSeconds < 10 ? "Did the button even have time to change color?" :
        quickestMergeSeconds < 60 ? "Your coffee was still too hot to drink." :
        quickestMergeSeconds < 300 ? "You could fit that merge into a single song." :
        "Somewhere, a progress bar feels left out.", theme: 5, motif: 14});
  }
  if (streak >= 3) {
    cards.push({id: "streak", layout: "metric", title: "The daily diff", value: streak,
      unit: "Consecutive days with a sampled public PR opening (UTC)",
      quip: streak >= 7 ? "Even the weekend got a green square." :
        "A sequel. Then a sequel to the sequel.", theme: 2, motif: 12});
  }
  // A burst can account for the whole winning weekday. Don't quiz someone
  // about that same set of PRs or retell it as a weekend story.
  const burstWeekday = new Date(busiestDay * 86400000).getUTCDay();
  const repeatedPeak = burst >= 3 && burstWeekday === peakWeekday && burst === weekdays[peakWeekday];
  const quiz = sampleSize >= 4 && dates.length > 1 && peakWeekday !== -1 && !repeatedPeak;
  if (quiz) {
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const choices = [...weekdays.keys()].sort((a, b) => weekdays[b] - weekdays[a])
      .slice(0, 4).map(day => names[day]).sort();
    cards.push({id: "weekday-quiz", layout: "quiz", title: "Your busiest PR day?",
      options: choices, answer: choices.indexOf(names[peakWeekday]),
      quip: `${weekdays[peakWeekday]} of ${sampleSize} sampled public PRs opened on this day of the week (UTC).`,
      theme: 0, motif: 13});
  }
  if (burst >= 3) {
    cards.push({id: "burst", layout: "metric", title: "One more tiny change", value: burst,
      unit: `Sampled public PRs you opened on ${dateLabel(busiestDay)} (UTC)`,
      quip: burst >= 6 ? "Did you leave any branch names for tomorrow?" :
        "The “New pull request” button remembers you.", theme: 1, motif: 9});
  }
  const weekendDay = day => day === 0 || day === 6;
  const weekendCovered = (burst >= 3 && weekendDay(burstWeekday) && weekend === burst) ||
    (quiz && weekendDay(peakWeekday) && weekend === weekdays[peakWeekday]);
  if (weekend >= 2 && weekend * 3 >= sampleSize && !weekendCovered) {
    cards.push({id: "weekend", layout: "metric", title: "Weekend edition", value: weekend,
      unit: `Of ${sampleSize} sampled public PRs opened on Saturday or Sunday (UTC)`,
      quip: "The diff missed your out-of-office reply.", theme: 4, motif: 11});
  }
  if (sampleSize >= 4) {
    cards.push({id: "hours", layout: "hist", title: "Your PR clock", bins: hours,
      unit: `Hour opened for ${sampleSize} sampled public PRs (UTC)`,
      quip: peakHour === -1 ? "Even the clock couldn’t pick a favorite." :
        `The hour starting at ${String(peakHour).padStart(2, "0")}:00 UTC took the lead.`,
      theme: 3, motif: 15});
  }
  if (sampleSize && sampleSize <= 2 && !cards.length) {
    cards.push({id: "timestamp", layout: "metric", title: "A moment in diff",
      value: dateLabel(dates.at(-1)), unit: "Latest sampled public PR opening (UTC)",
      quip: "One little square on the calendar. A whole diff behind it.", theme: 4, motif: 10});
  }

  // Favor unusual moments over generic distributions and keep the recap short.
  return {cards: cards.slice(0, 3), facts};
}
