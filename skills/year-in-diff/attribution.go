package main

import (
	"cmp"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Use the same anchored, line-level rules in the Go collector and web build.
// A product name alone is not attribution. Restrict trailers to known assistant
// names and addresses so a person named Claude or Cody isn't treated as a bot.
const assistant = `(github copilot|copilot|claude( code)?|openai codex|codex|chatgpt|cursor( agent)?|gemini( cli)?|google gemini|devin|qwen( code)?|grok|aider|windsurf|amazon q|codeium|opencode|openai chatgpt|gpt-[0-9.]+)`
const trailer = `(co[- ]?authored[- ]by|assisted[- ]by|generated-by|ai-assisted-by|ai assistance|ai tools? used|ai attribution|ai-assisted|ai agent):[ \t]*(\*\*|__)?[ \t]*`
const toolSuffix = `(\[bot\])?([ \t]+(opus|sonnet|haiku|pro|flash))?([ \t]+[0-9.]+)?`
const creditEnd = `\]?(\([^)]*\))?[.!*_]*$`
const creditPattern = `^([-*+] )?(🤖[ \t]*)?(\*\*|__)?` +
	`(` + trailer + `\[?` + assistant + toolSuffix + creditEnd +
	`|co-authored-by:[^<>]*<(noreply@anthropic\.com|cursoragent@cursor\.com|copilot@github\.com|[0-9]+\+(copilot|(claude|cursor|copilot-swe-agent|devin-ai-integration|chatgpt-codex-connector)\[bot\])@users\.noreply\.github\.com)>$` +
	`|((this |the )?(pr|pull request|commit|code|description|patch|change) (was |is )?)?(generated|written|created|drafted|implemented|co-authored|assisted) (with|by|using) (the help of )?\[?(` + assistant + `|ai)` + toolSuffix + creditEnd + `)`

// Match either representation returned for the Copilot app. Require Bot
// separately so a similarly named person never qualifies via this list.
const codingAppPattern = `^(copilot(\[bot\])?|(copilot-swe-agent|claude|cursor|devin-ai-integration|chatgpt-codex-connector)\[bot\])$`

var codingApp = regexp.MustCompile("(?i)" + codingAppPattern)

var creditLine = regexp.MustCompile("(?i)" + creditPattern)
var hiddenComment = regexp.MustCompile(`(?s)<!--.*?(-->|$)`)

func hasCredit(message string) bool {
	if message == "" {
		return false
	}
	var fence string
	for _, line := range strings.Split(hiddenComment.ReplaceAllString(message, ""), "\n") {
		if strings.HasPrefix(line, "    ") || strings.HasPrefix(line, "\t") {
			continue
		}
		line = strings.TrimSpace(line)
		if fence != "" {
			if strings.HasPrefix(line, fence) {
				fence = ""
			}
			continue
		}
		if strings.HasPrefix(line, "```") || strings.HasPrefix(line, "~~~") {
			fence = line[:3]
			continue
		}
		if creditLine.MatchString(line) {
			return true
		}
	}
	return false
}

// Discard the newly requested free text before writing the local response cache.
func reduceCredits(nodes []object) {
	for _, n := range nodes {
		if body, ok := n["body"]; ok {
			if text, valid := body.(string); valid || body == nil {
				n["credit"] = hasCredit(text)
				n["blank"] = strings.TrimSpace(text) == ""
			}
			delete(n, "body")
		}
		if _, ok := n["message"]; ok {
			if text, valid := n["message"].(string); valid {
				n["credit"] = hasCredit(text)
			}
			delete(n, "message")
		}
		if merge := asObject(n["mergeCommit"]); merge != nil {
			n["mergeCredit"] = hasCredit(str(merge, "message"))
			delete(merge, "message")
		}
	}
}

func addCreditCards(list *cardList, prs, merged, commits []row, chronotype bool) {
	var blank, descriptions, ordinary, scannedPRs, scannedCommits, hits, overnight int
	mergeIDs := map[string]bool{}
	for _, pr := range prs {
		if pr.Source != "github" || !pr.CreditKnown {
			continue
		}
		scannedPRs++
		if pr.BlankDescription {
			blank++
		}
		if pr.Credit {
			descriptions++
		}
	}
	if blank >= 2 {
		list.add(card{ID: "minimalist", Layout: "metric", Title: "The Minimalist", Value: blank,
			Unit: fmt.Sprintf("Of %d collected PRs had a blank description", scannedPRs),
			Quip: "The diff had the floor."})
	}
	// Include the resulting merge/squash message for the viewer's PR even
	// when a maintainer merged it. Its SHA may also occur in authored history.
	for _, pr := range merged {
		if pr.MergeCredit && pr.MergeID != "" {
			mergeIDs[pr.MergeID] = true
		}
	}
	for _, c := range commits {
		if c.Source != "github" || !c.CreditKnown {
			continue
		}
		scannedCommits++
		if !c.Credit {
			continue
		}
		hits++
		if c.At.UTC().Hour() < 6 {
			overnight++
		}
		if mergeIDs[c.ID] {
			continue
		}
		if c.IsMerge {
			mergeIDs[c.ID] = true
		} else {
			ordinary++
		}
	}
	if descriptions+len(mergeIDs)+ordinary > 0 {
		list.add(card{ID: "ai_credits", Layout: "bars", Title: "AI in the credits",
			Items: []pair{{"PR descriptions", descriptions}, {"Merge messages", len(mergeIDs)}, {"Other commits", ordinary}},
			Unit:  "Explicit credits only. Uncredited AI help is invisible.",
			Quip:  "A mention in the credits tells us nothing about who wrote which lines."})
	}
	label := "commit messages"
	total := scannedCommits
	if descriptions >= 2 && scannedPRs >= 3 {
		label, hits, total = "PR descriptions", descriptions, scannedPRs
	}
	if hits >= 2 && total >= 3 {
		list.add(card{ID: "orchestrator", Layout: "metric", Title: "The Orchestrator",
			Value: fmt.Sprintf("%.0f%%", math.Round(100*float64(hits)/float64(total))),
			Unit:  fmt.Sprintf("%d of %d collected %s explicitly credited AI", hits, total, label),
			Quip:  "Credits can be left out. They can’t tell us how much code AI wrote."})
	}
	if chronotype && overnight >= 2 {
		list.add(card{ID: "night_shift", Layout: "metric", Title: "The Night Shift", Value: overnight, Private: true,
			Unit: "AI-credited commits authored from midnight to 6 am UTC", Quip: "Somewhere, it was still yesterday."})
	}
	addBurstCard(list, commits)
}

// Count additions recorded together, without extrapolating typing speed.
// Merge diffs can repeat changes that have already been counted.
func addBurstCard(list *cardList, commits []row) {
	byRepo := map[string][]row{}
	for _, c := range commits {
		if c.Source == "github" && !c.IsMerge && c.Group != "" && c.Additions > 0 {
			key := strings.ToLower(c.Group)
			byRepo[key] = append(byRepo[key], c)
		}
	}
	best, count := 0, 0
	for _, group := range byRepo {
		slices.SortFunc(group, func(a, b row) int { return cmp.Or(a.At.Compare(b.At), strings.Compare(a.ID, b.ID)) })
		start, total := 0, 0
		for i, c := range group {
			total += c.Additions
			for c.At.Sub(group[start].At) > 10*time.Minute {
				total -= group[start].Additions
				start++
			}
			n := i - start + 1
			if n >= 3 && (total > best || total == best && n > count) {
				best, count = total, n
			}
		}
	}
	if best >= 1000 {
		list.add(card{ID: "commit_burst", Layout: "metric", Title: "A very busy ten minutes", Value: best,
			Unit: fmt.Sprintf("Lines added in %d commits to one repo within ten minutes", count),
			Quip: "Commit times can reflect a batch, a rebase or generated files. They don’t identify AI."})
	}
}

// Review activity belongs to the reviewer. Authorship remains with the
// account that opened the PR, even when that account is a coding app.
func addAIReviewCards(list *cardList, rows []row, viewer string, start, end time.Time) {
	if viewer == "" {
		return
	}
	reviewed := map[string]bool{}
	approvals := map[string]row{}
	for _, r := range rows {
		if r.Source != "github" || r.Kind != "review" || r.Actor != viewer || r.Target == "" || r.Target == viewer ||
			(!r.AppAuthor && !r.Credit) || r.PullRequestID == "" || r.PullOpened.IsZero() || r.At.Before(r.PullOpened) {
			continue
		}
		switch r.ReviewState {
		case "APPROVED":
			// Look across the year boundary so a reapproval isn't timed as the first.
			if first, ok := approvals[r.PullRequestID]; !ok || r.At.Before(first.At) {
				approvals[r.PullRequestID] = r
			}
		case "COMMENTED", "CHANGES_REQUESTED", "DISMISSED":
		default:
			continue
		}
		if between(r.At, start, end) {
			reviewed[r.PullRequestID] = r.AppAuthor
		}
	}
	if len(reviewed) == 0 {
		return
	}
	apps := 0
	var times []float64
	for id, app := range reviewed {
		if app {
			apps++
		}
		if r, ok := approvals[id]; ok && between(r.At, start, end) {
			times = append(times, r.At.Sub(r.PullOpened).Seconds())
		}
	}
	list.add(card{ID: "ai_reviews", Layout: "metric", Title: "Trust, but Verify", Value: len(reviewed), Private: true,
		Unit: "Distinct AI-linked PRs you reviewed this year",
		Quip: fmt.Sprintf("%d by coding apps · %d with AI credits. Repeat reviews count once.", apps, len(reviewed)-apps)})
	if len(times) < 3 {
		return
	}
	slices.Sort(times)
	seconds := (times[len(times)/2] + times[(len(times)-1)/2]) / 2
	title := "On your watch"
	if seconds <= 300 {
		title = "The Rubber Stamp?"
	}
	scale, unit := 1.0, "sec"
	switch {
	case seconds >= 86400:
		scale, unit = 86400, "d"
	case seconds >= 3600:
		scale, unit = 3600, "hr"
	case seconds >= 60:
		scale, unit = 60, "min"
	}
	list.add(card{ID: "ai_approval", Layout: "metric", Title: title, Value: fmt.Sprintf("%.0f %s", math.Round(seconds/scale), unit), Private: true,
		Unit: fmt.Sprintf("Median from opening to your first approval on %d AI-linked PRs", len(times)),
		Quip: "The clock includes waiting. Your reading speed remains a mystery."})
}
