package main

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Use the same anchored, line-level rules in the Go collector and web build.
// A product name alone is not attribution. Restrict trailers to known assistant
// names and addresses so a person named Claude or Cody isn't treated as a bot.
const assistant = `(github copilot|copilot|claude( code)?|openai codex|codex|chatgpt|cursor( agent)?|gemini( cli)?|google gemini|devin|qwen( code)?|grok|aider|windsurf|amazon q|codeium|opencode|openai chatgpt|gpt-[0-9.]+)`
const trailer = `(co[- ]?authored[- ]by|assisted[- ]by|generated-by|ai-assisted-by|ai assistance|ai tools? used):[ \t]*`
const toolSuffix = `(\[bot\])?([ \t]+(opus|sonnet|haiku|pro|flash))?([ \t]+[0-9.]+)?`
const creditPattern = `^([-*+] )?(🤖[ \t]*)?(\*\*|__)?` +
	`(` + trailer + `(\*\*)?\[?` + assistant + toolSuffix + `\]?([ \t]*<[^<>]+>|\([^)]*\))?[.!*]*$` +
	`|co-authored-by:[^<>]*<(noreply@anthropic\.com|cursoragent@cursor\.com|copilot@github\.com)>$` +
	`|((this |the )?(pr|pull request|commit|code|description|patch) (was |is )?)?(generated|written|created|drafted|implemented|co-authored|assisted) (with|by|using) (the help of )?\[?(` + assistant + `|ai)(\b|$))`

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
		if _, ok := n["body"]; ok {
			n["credit"] = hasCredit(str(n, "body"))
			delete(n, "body")
		}
		if _, ok := n["message"]; ok {
			n["credit"] = hasCredit(str(n, "message"))
			delete(n, "message")
		}
		if merge := asObject(n["mergeCommit"]); merge != nil {
			n["mergeCredit"] = hasCredit(str(merge, "message"))
			delete(merge, "message")
		}
	}
}

func addCreditCards(list *cardList, prs, merged, commits []row) {
	var descriptions, ordinary int
	mergeIDs := map[string]bool{}
	for _, pr := range prs {
		if pr.Credit {
			descriptions++
		}
	}
	// Include the resulting merge/squash message for the viewer's PR even
	// when a maintainer merged it. Its SHA may also occur in authored history.
	for _, pr := range merged {
		if pr.MergeCredit && pr.MergeID != "" {
			mergeIDs[pr.MergeID] = true
		}
	}
	for _, c := range commits {
		if !c.Credit || mergeIDs[c.ID] {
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
