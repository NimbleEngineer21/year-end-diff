import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {runInThisContext} from "node:vm";

const script = await readFile(new URL("../skills/year-in-diff/assets/public-variety.js", import.meta.url), "utf8");
const publicStoryVariety = runInThisContext(`(() => { ${script}\nreturn publicStoryVariety; })()`);
const story = items => publicStoryVariety(items, "octocat", 2026);
const pr = (date, time = "09:00:00") => ({created_at: `2026-${date}T${time}Z`});
const find = (result, id) => result.cards.find(card => card.id === id);

test("a sparse sample tells a small story without implying a work schedule", () => {
  assert.deepEqual(story([]).cards, []);
  const single = story([pr("05-12", "23:59:59")]);
  assert.equal(find(single, "timestamp").value, "May 12");
  assert.match(find(single, "timestamp").unit, /sampled.*UTC/);
  const sparse = story([pr("12-10", "22:00:00"), pr("10-01", "12:00:00"), pr("08-01", "12:00:00")]);
  assert.deepEqual(sparse.cards, []);
  assert.deepEqual(sparse.facts, {sampleSize: 3, streak: 1, burst: 1, weekend: 1,
    peakWeekday: 4, peakHour: 12, quickestMergeSeconds: -1});
});

test("count UTC dates once per streak, preserve distinct openings for a burst", () => {
  const items = [pr("03-02", "00:00:00"), pr("03-01"), pr("03-01"), pr("02-28", "23:59:59"), pr("03-01")];
  const result = story(items);
  assert.deepEqual(result, story([...items].reverse()));
  assert.equal(find(result, "streak").value, 3);
  assert.equal(find(result, "burst").value, 3);
  assert.match(find(result, "burst").unit, /Mar 1 \(UTC\)/);
  assert.equal(result.cards.length, 3);
  assert.equal(new Set(result.cards.map(card => card.id)).size, 3);
  assert.equal(story([pr("03-01"), pr("03-03"), pr("03-04")]).facts.streak, 2);
});

test("skip ties for quiz and peak hour, count both weekend days", () => {
  const items = [pr("03-07"), pr("03-08"), pr("03-16", "10:00:00"), pr("03-24", "10:00:00")];
  const result = story(items);
  assert.equal(result.facts.peakWeekday, -1);
  assert.equal(result.facts.peakHour, -1);
  assert.equal(find(result, "weekday-quiz"), undefined);
  assert.equal(find(result, "weekend").value, 2);
  const histogram = find(result, "hours");
  assert.equal(histogram.bins.length, 24);
  assert.equal(histogram.bins[9], 2);
  assert.equal(histogram.bins[10], 2);
  assert.equal(histogram.bins.reduce((sum, n) => sum + n), 4);
  const peak = story([...items, pr("03-15")]);
  const quiz = find(peak, "weekday-quiz");
  assert.equal(new Set(quiz.options).size, 4);
  assert.equal(quiz.options[quiz.answer], "Sunday");
  assert.match(quiz.quip, /2 of 5 sampled.*UTC/);
  assert.match(find(peak, "hours").quip, /09:00 UTC/);
});

test("merge timing requires explicit in-year evidence and never assumes closure means merged", () => {
  const merged = merged_at => ({...pr("01-01"), pull_request: {merged_at}});
  const invalid = [{...pr("01-01"), closed_at: "2026-01-01T09:00:01Z"},
    merged(null), merged("2026-01-01T08:59:59Z"), merged("2027-01-01T09:00:00Z")];
  assert.equal(story(invalid).facts.quickestMergeSeconds, -1);
  assert.equal(find(story([merged("2026-01-01T10:00:01Z")]), "quick-merge"), undefined);
  const hour = merged("2026-01-01T10:00:00Z");
  assert.equal(find(story([hour]), "quick-merge").value, 3600);
  const quick = find(story([...invalid, hour, merged("2026-01-01T09:00:01Z")]), "quick-merge");
  assert.equal(quick.value, 1);
  assert.match(quick.unit, /^Second /);
  const speedy = find(story([merged("2026-01-01T09:00:37Z")]), "quick-merge");
  assert.match(speedy.quip, /coffee/);
  assert.notEqual(speedy.quip, quick.quip);
  assert.notEqual(speedy.quip, find(story([hour]), "quick-merge").quip);
});

test("reject malformed or unrelated records, count IDs once, and keep source strings out of output", () => {
  const good = {...pr("01-01"), user: {login: "OctoCat"}, title: "secret-title", id: 4};
  const result = story([null, {}, {created_at: "2025-12-31T23:59:59Z"}, pr("02-31"),
    {created_at: "2026-12-12T12:00:00"}, {...good, user: {login: "someone-else"}}, good, good]);
  assert.equal(result.facts.sampleSize, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret-title|octocat|someone-else/i);
});

test("a single Saturday burst doesn't become a quiz and weekend card too", () => {
  const saturday = Array.from({length: 3}, () => pr("03-07"));
  const burst = story([...saturday, pr("03-09")]);
  assert.ok(find(burst,"burst"));
  assert.equal(find(burst,"weekday-quiz"), undefined);
  assert.equal(find(burst,"weekend"), undefined);
  const split = story([...saturday, pr("03-08"), pr("03-09")]);
  assert.equal(find(split,"weekend").value,4);
  const differentDays = story([pr("03-07"), pr("03-14"), pr("03-09"), pr("03-10")]);
  assert.ok(find(differentDays,"weekday-quiz"));
  assert.equal(find(differentDays,"weekend"), undefined);
});
