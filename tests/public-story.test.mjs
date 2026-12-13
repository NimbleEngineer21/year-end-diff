import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {runInThisContext} from "node:vm";

const script = await readFile(new URL("../skills/year-in-diff/assets/public-story.js", import.meta.url), "utf8");
const personalize = runInThisContext(`(() => { ${script}\nreturn personalizePublicStory; })()`);
const facts = {months: Array(12).fill(0), ranked: [], outside: 0, allOpenings: false};
const opened = {id: "opened", value: 9};
const merged = {id: "merged", value: 1};
const share = {id: "public", title: "2026 in diff", items: [["Opened", 9], ["Merged", 1]]};
const ids = cards => cards.map(card => card.id);

test("a sub-minute merge leads over a short streak, with the actual time on the finale", () => {
  const quick = {id: "quick-merge", value: 37};
  const streak = {id: "streak", value: 3};
  const result = personalize([opened, streak, quick, share], facts);
  assert.equal(result[0].id, quick.id);
  assert.equal(result.at(-1).title, "The Speedrunner");
  assert.match(result.at(-1).quip, /37 seconds/);
  assert.equal(personalize([opened, {...streak, value: 7}, quick, share], facts)[0].id, streak.id);
});

test("the observed comeback frames the story without altering the cards' evidence", () => {
  const ranked = [["team/app", 2], ["octocat/project", 1]];
  const months = [0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1];
  const cards = [opened, merged, {id: "repos", items: ranked, unit: "Sample of 3 recent public PRs"},
    {id: "months", bins: months}, {id: "comeback", value: 131, unit: "Days between observed PRs"}, share];
  const original = structuredClone(cards);
  const data = {...facts, ranked, months, outside: 1};
  const result = personalize(cards, data);
  assert.deepEqual(ids(result), ["comeback", "opened", "repos", "months", "merged", "public"]);
  assert.equal(result.at(-1).title, "The Comeback Kid");
  assert.match(result.at(-1).quip, /131 days between observed PRs/);
  assert.match(result[3].quip, /3 months tied/);
  assert.deepEqual(result, personalize(cards, data));
  assert.deepEqual(cards, original);
  assert.deepEqual(result.at(-1).focus,{id:"comeback",value:131,unit:"days between observed PRs in one repo"});
  for (const {title, quip, focus, ...evidence} of result) {
    assert.ok(quip);
    const {title: oldTitle, ...before} = original.find(card => card.id === evidence.id);
    assert.deepEqual(evidence, before);
  }
});

test("a sample cannot establish a year-wide favorite repo or month", () => {
  const data = {...facts, ranked: [["team/app", 9]], months: [1, 8, ...Array(10).fill(0)]};
  const cards = [opened, {id: "repos"}, {id: "months"}, share];
  assert.equal(personalize(cards, data).at(-1).title, share.title);
  const full = {...data, allOpenings: true};
  assert.equal(personalize(cards, full).at(-1).title, "The Resident");
  const spread = {...full, ranked: [["team/app", 7], ["team/tools", 2]]};
  const rush = personalize(cards, spread).at(-1);
  assert.equal(rush.title, "The February Rush");
  assert.deepEqual(rush.focus, {id: "months", value: 8, unit: "of 9 PRs opened in February (UTC)", month: 1});
  assert.equal(personalize(cards, {...spread, months: [1, 7, ...Array(10).fill(0)]}).at(-1).title, share.title);
});

test("standout moments lead only when the matching evidence card is present", () => {
  for (const [id, value, title] of [
    ["streak", 4, "On a Roll"], ["quick-merge", 60, "The Speedrunner"],
    ["burst", 8, "The Serial Opener"], ["weekend", 5, "The Weekend Edition"]
  ]) {
    const hook = {id, value, quip: "Original caption", unit: "Sample"};
    const quiz = {id: "weekday-quiz", answer: 2, quip: "Sample UTC qualifier"};
    const result = personalize([opened, share, merged, hook, quiz], facts);
    assert.deepEqual(ids(result), [id, "opened", "weekday-quiz", "merged", "public"]);
    assert.deepEqual(result[0], hook);
    assert.deepEqual(result[2], quiz);
    assert.equal(result.at(-1).title, title);
  }
  const result = personalize([opened, merged, share], {...facts, streak: 4});
  assert.equal(result.at(-1).title, share.title);
});

test("positive evidence survives sampling, including all twelve months and outside repos", () => {
  const many = {...opened, value: 112};
  const cards = [many, {id: "repos"}, {id: "months"}, {...share, items: [["Opened", 112]]}];
  const months = Array(12).fill(1);
  assert.equal(personalize(cards, {...facts, months}).at(-1).title, "The Regular");
  months[0] = 0;
  const outside = personalize(cards, {...facts, months, outside: 6});
  assert.equal(outside.at(-1).title, "The Frequent Flyer");
  assert.match(outside.at(-1).quip, /at least 6 repos/);
  assert.equal(outside.at(-1).focus.value, "≥6");
  assert.equal(personalize(cards, {...facts, months}).at(-1).title, "The Century Club");
});

test("merges can lead on their own even when the opened count is zero or missing", () => {
  const summary = {...share, items: [["Opened", 0], ["Merged", 1]]};
  const result = personalize([merged, summary], facts);
  assert.deepEqual(result.at(-1).items, [["Merged", 1], ["Opened", 0]]);
  assert.equal(summary.items[0][1], 0);
  const partial = {...share, unit: "Available results", items: [["Merged", "≥1"]]};
  const sparse = personalize([{...merged, value: "≥1"}, partial], {...facts, partial: true});
  assert.deepEqual(sparse.at(-1).items, partial.items);
  assert.equal(sparse.at(-1).unit, partial.unit);
  assert.equal(sparse.at(-1).title, share.title);
  const empty = personalize([{id: "public-repos", value: 0}, summary], facts);
  assert.deepEqual(ids(empty), ["public-repos", "public"]);
  assert.equal(empty.at(-1).focus.value, 0);
  assert.match(empty.at(-1).quip, /No public PR openings or merges/);
});
