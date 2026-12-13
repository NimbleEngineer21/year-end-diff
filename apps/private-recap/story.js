// Runs on the Worker, never embed individual PR records in the page.
export function story({year,opened,merged,sample}) {
  if (!opened && !merged) return [];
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
  cards.push(...variety.cards, {id:"public",layout:"share",title:year+" in diff",theme:3,motif:5,
    items:[["PRs opened",opened],["PRs merged",merged]],unit:"Across your selected GitHub repositories"});
  const ordered = personalizePublicStory(cards,{months,allOpenings:sample.length===opened,ranked:[],outside:0});
  for (const card of ordered) {
    // The shared narrative templates describe the public sample by default.
    for (const field of ["quip","unit"]) if (card[field]) card[field]=card[field].replace(/\bpublic /gi,"");
  }
  return ordered;
}
