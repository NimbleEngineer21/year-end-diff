package main

import (
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

func agentLogin(login string) bool {
	return accountLogin.MatchString(strings.TrimSuffix(login, "[bot]"))
}

type agentActivity struct {
	PRs      int  `json:"prs"`
	Commits  int  `json:"commits"`
	Tickets  *int `json:"tickets,omitempty"`
	Reviewed int  `json:"prs_reviewed_by_you"`
}

// Search only authored items. The viewer's Issues source also includes assignments.
func authoredItems(a *api, login, kind string, dates window) (int, error) {
	filter, node := "is:pr", "PullRequest"
	if kind == "issue" {
		filter, node = "is:issue", "Issue"
	}
	nodes, err := ghSearch(a, ghJob{filter + " author:" + login, "created", dates}, "... on "+node+" { id createdAt "+ghAuthor+" }")
	if err != nil {
		return 0, err
	}
	seen := map[string]bool{}
	for _, n := range nodes {
		if id := str(n, "id"); id != "" && ghActor(n) == login && between(instant(n, "createdAt"), dates.start, dates.end) {
			seen[id] = true
		}
	}
	return len(seen), nil
}

// GitHub commit search covers indexed default branches. Discard response
// bodies after each page and count each SHA only once, including across forks.
func agentCommits(a *api, login string, dates window, seen map[string]bool) error {
	query := "author:" + login + " author-date:" + iso(dates.start) + ".." + iso(dates.end.Add(-time.Second))
	for page := 1; ; page++ {
		params := url.Values{"q": {query}, "per_page": {"100"}, "page": {strconv.Itoa(page)}}
		result, err := a.call("https://api.github.com/search/commits", params, nil, 2)
		if err != nil {
			return err
		}
		total := int(number(result["total_count"]))
		if total >= 1000 {
			left, right, err := dates.bisect()
			if err != nil {
				return err
			}
			if err = agentCommits(a, login, left, seen); err != nil {
				return err
			}
			return agentCommits(a, login, right, seen)
		}
		items := objects(result["items"])
		if asBool(result["incomplete_results"]) || result["total_count"] == nil || result["items"] == nil || len(items) < min(100, total-(page-1)*100) {
			return errors.New("GitHub returned incomplete commit results")
		}
		for _, item := range items {
			sha := str(item, "sha")
			date := stamp(str(item, "commit", "author", "date"))
			if sha != "" && strings.EqualFold(str(item, "author", "login"), login) && between(date, dates.start, dates.end) {
				seen[sha] = true
			}
		}
		if page*100 >= total {
			return nil
		}
	}
}

func collectAgent(a *api, login string, dates window, issues bool) (agentActivity, error) {
	var n agentActivity
	prs, err := authoredItems(a, login, "pr", dates)
	if err != nil {
		return n, err
	}
	n.PRs = prs
	if issues {
		tickets, err := authoredItems(a, login, "issue", dates)
		if err != nil {
			return n, err
		}
		n.Tickets = &tickets
	}
	shas := map[string]bool{}
	if err := agentCommits(a, login, dates, shas); err != nil {
		return n, err
	}
	n.Commits = len(shas)
	return n, nil
}

// Count distinct PRs reviewed during this year, even if opened earlier.
// Do not turn agent-authored rows into personal activity or share highlights.
func addAgentCards(s *summary, rows []row, viewer string, logins []string, activity map[string]agentActivity, dates window, reveal bool) {
	seen := map[string]bool{}
	for _, r := range rows {
		n, listed := activity[r.Target]
		if !listed || r.Kind != "review" || r.Source != "github" || r.Actor != viewer {
			continue
		}
		if r.PullRequestID != "" && !seen[r.PullRequestID] && between(r.At, dates.start, dates.end) {
			n.Reviewed++
			activity[r.Target] = n
			seen[r.PullRequestID] = true
		}
	}
	stats := map[string]agentActivity{}
	detail := card{ID: "agent_activity", Title: "Meet the crew", Layout: "list", Unit: "PRs / commits", Private: true}
	var prs, reviewed int
	for i, login := range logins {
		n := activity[login]
		label := numberedLabel(i, "Agent")
		if reveal {
			label = login
		}
		stats[label] = n
		prs += n.PRs
		reviewed += n.Reviewed
		numbers := fmt.Sprintf("%d / %d", n.PRs, n.Commits)
		if n.Tickets != nil {
			detail.Unit = "PRs / commits / issues opened"
			numbers += fmt.Sprintf(" / %d", *n.Tickets)
		}
		if i < 7 {
			detail.Items = append(detail.Items, pair{label, numbers})
		}
	}
	s.Stats["agents"] = stats
	s.Stats["agent_prs_reviewed"] = reviewed
	s.Cards = append(s.Cards,
		card{ID: "agents", Title: "You and your agents", Layout: "bars", Unit: "Pull requests opened this year", Items: []pair{{"You", s.Stats["prs"]}, {"Your agents", prs}}, Private: true},
		detail,
		card{ID: "agent_reviews", Title: "In the pilot seat", Layout: "metric", Value: reviewed, Unit: "Distinct agent PRs you reviewed this year", Private: true})
	s.Notes = append(s.Notes, "Agent counts cover the listed accounts across visible GitHub search results. Commits cover indexed default branches only.")
	if len(logins) > 7 {
		s.Notes = append(s.Notes, "The first seven agents appear individually in the deck. See summary.json for every agent.")
	}
}

func agentBreakdown(a *api, s *summary, rows []row, viewer string, logins []string, zone *time.Location, issues, reveal bool) error {
	if slices.Contains(logins, viewer) {
		return errors.New("--agents cannot include your own GitHub login")
	}
	start, end := yearBounds(s.Year, zone)
	dates := window{start, end}
	activity := map[string]agentActivity{}
	for i, login := range logins {
		n, err := collectAgent(a, login, dates, issues)
		if err != nil {
			return fmt.Errorf("could not collect %s: %w", numberedLabel(i, "Agent"), err)
		}
		activity[login] = n
	}
	addAgentCards(s, rows, viewer, logins, activity, dates, reveal)
	return nil
}
