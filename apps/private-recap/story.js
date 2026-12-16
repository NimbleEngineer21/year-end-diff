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
    title:"The rhythm of your year",unit:"Monthly openings from "+sample.length+" of "+opened+" PRs (UTC)",theme:4,motif:2});
  if (commits) cards.push({id:"commits",layout:"metric",title:"In the history",value:commits,
    unit:"Distinct sampled commits from selected repos and public activity",theme:2,motif:4,
    quip:"Each commit counts once across repositories."});
  if (credits) cards.push(...creditStories(credits));
  cards.push(...variety.cards, {id:"public",layout:"share",title:year+" in diff",theme:3,motif:5,
    items:[["PRs opened",opened],["PRs merged",merged],...(commits ? [["Sampled commits",commits]] : [])],
    unit:commits ? "PRs from selected repos. Commits also include public activity." : "Across your selected GitHub repositories"});
  const ordered = personalizePublicStory(cards,{months,allOpenings:sample.length===opened,ranked:[],outside:0});
  if (commits && !opened && !merged) {
    const finale = ordered.at(-1);
    finale.items.unshift(finale.items.pop());
  }
  for (const card of ordered) {
    // Remove "public" only from shared PR templates. Commit and summary
    // units explicitly describe both sources for enhanced runs.
    if (card.quip) card.quip = card.quip.replace(/\bpublic /gi,"");
    if (card.unit && card.id!=="commits" && card.id!=="public") {
      card.unit = card.unit.replace(/\bpublic /gi,"");
    }
  }
  return ordered;
}
