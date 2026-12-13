import test from "node:test";
import assert from "node:assert/strict";
import {story} from "../apps/private-recap/page.generated.mjs";
import {insights} from "../apps/private-recap/insights.mjs";

const year = 2026;
const day = (month,date=1,seconds=null) => ({at:Date.UTC(year,month-1,date),seconds});

test("private highlights respect timing boundaries, sample size and prior-year openings", () => {
  for (const [sample, title, lead] of [
    [Array.from({length:12},(_,i)=>day(i+1)), "The Regular","months"],
    [[day(1,1),day(1,2),day(1,3)],"On a Roll","streak"],
    [[day(1,1,1)],"The Speedrunner","quick-merge"],
    [[day(1),day(1),day(1)],"The Serial Opener","burst"],
    [[day(1,3),day(1,4)],"The Weekend Edition","weekend"],
    [[day(2,2),day(2,4),day(2,6),day(3)],"The February Rush","months"]
  ]) {
    const cards = story({year,opened:sample.length,merged:1,sample});
    assert.equal(cards[0].id,lead);
    assert.equal(cards.at(-1).title,title);
    assert.doesNotMatch(JSON.stringify(cards.map(c=>[c.unit,c.quip])),/\bpublic\b/i);
    if (lead==="quick-merge") assert.match(cards.at(-1).quip,/1 second\./);
  }
  const partial = story({year,opened:100,merged:102,sample:[day(2,2),day(2,4),day(2,6),day(3)]});
  assert.equal(partial.at(-1).title,"The Century Club");
  const previous = story({year,opened:0,merged:4,sample:[]});
  assert.deepEqual(previous.at(-1).items[0],["PRs merged",4]);
});

test("missing identity, invalid PRs and malformed search results cannot create credits",async () => {
  const viewer = {id:"me",login:"fox"};
  const base = {year,viewer,repos:new Map(),groups:[],sample:[]};
  const calls = [];
  const get = async path => { calls.push(path); return {items:[],total_count:-1}; };
  for (const scenario of [
    {viewer:null,groups:[" repo:team/app"]},
    {sample:[{repo:"unselected",id:"pr",number:3}]},
    {groups:[" repo:team/app"]}
  ]) {
    const result = await insights({...base,...scenario,get});
    assert.equal(result.partial,true);
    assert.deepEqual(result.counts,[0,0,0]);
    assert.deepEqual(result.scanned,[0,0,0]);
  }
  assert.equal(calls.length,1);
});

test("one credit story keeps the percentage, its denominator and distinct sources", () => {
  const lookup = (counts,scanned) => {
    const cards = story({year, opened:7, merged:0, sample:[], credits:{counts,scanned,blank:0,overnight:0}});
    const matches = cards.filter(c => ["ai-credits","orchestrator"].includes(c.id));
    assert.equal(matches.length,1);
    return matches[0];
  };
  const pr = lookup([4,1,2],[7,3,9]);
  assert.equal(pr.value,"57%");
  assert.match(pr.unit,/4 of 7 sampled PR descriptions/);
  assert.deepEqual(pr.items,[["Merge commits","1 of 3"],["Other commits","2 of 9"]]);
  const commit = lookup([1,1,2],[7,3,9]);
  assert.equal(commit.value,"25%");
  assert.match(commit.unit,/3 of 12 sampled commit messages/);
  assert.equal(commit.items.length,3);
  assert.deepEqual(lookup([0,0,2],[0,0,3]).items,[]);
  const small = lookup([1,0,0],[2,0,0]);
  assert.equal(small.value,undefined);
  assert.deepEqual(small.items,[["PR descriptions","1 of 2"]]);
});
