// Runs on the Worker, never embed individual PR records in the page.
export function story({year,opened,merged,sample,credits}) {
  const commits = credits ? credits.scanned[1]+credits.scanned[2] : 0;
  if (!opened && !merged && !commits) return [];
  const months = Array(12).fill(0);
  const observations = sample.map(({at,seconds}) => {
    const date = new Date(at);
    months[date.getUTCMonth()]++;
    return {created_at:date.toISOString(), pull_request:{
      merged_at:seconds == null ? null : new Date(at+seconds*1000).toISOString()
    }};
  });
  const variety = publicStoryVariety(observations, "", year);
  const cards = [];
  if (opened) cards.push({id:"opened",layout:"metric",value:opened,
    unit:"Pull requests you opened this year",theme:0,motif:0});
  if (merged) cards.push({id:"merged",layout:"metric",title:"Across the finish line",value:merged,
    unit:"Your pull requests merged this year",theme:5,motif:7});
  if (months.filter(Boolean).length>1) cards.push({id:"months",layout:"hist",bins:months,
    title:"The rhythm of your year",unit:"Openings by month in the latest "+sample.length+" PRs (UTC)",theme:4,motif:2});
  if (commits) cards.push({id:"commits",layout:"metric",title:"In the history",value:commits,
    unit:"Distinct commits attributed to you in the sample",theme:2,motif:4,
    quip:"One SHA, one count. Even across repositories."});
  if (credits) cards.push(...creditStories(credits));
  cards.push(...variety.cards, {id:"public",layout:"share",title:year+" in diff",theme:3,motif:5,
    items:[["PRs opened",opened],["PRs merged",merged],...(commits ? [["Sampled commits",commits]] : [])],unit:"Across your selected GitHub repositories"});
  const ordered = personalizePublicStory(cards,{months,allOpenings:sample.length===opened,ranked:[],outside:0});
  if (commits && !opened && !merged) {
    const finale = ordered.at(-1);
    finale.items.unshift(finale.items.pop());
  }
  for (const card of ordered) {
    if (card.id === "ai-credits") card.unit = "Explicit AI credits in your sample";
    // The shared narrative templates describe the public sample by default.
    for (const field of ["quip","unit"]) if (card[field]) card[field]=card[field].replace(/\bpublic /gi,"");
  }
  return ordered;
}
