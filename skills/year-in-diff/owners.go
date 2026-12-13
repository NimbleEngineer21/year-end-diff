package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Keep flag order so the same login gets the same alias on each card.
func loginList(dst *[]string, valid func(string) bool) func(string) error {
	return func(value string) error {
		for _, part := range strings.Split(value, ",") {
			login := strings.ToLower(strings.TrimSpace(part))
			if !valid(login) {
				return errors.New("expected a comma-separated list of GitHub logins")
			}
			if !slices.Contains(*dst, login) {
				*dst = append(*dst, login)
			}
		}
		return nil
	}
}

type ownerActivity struct {
	PRs     int `json:"prs"`
	Reviews int `json:"reviews_given"`
	Commits int `json:"commits"`
}

func ownerCounts(rows []row, viewer string, year int, zone *time.Location) map[string]ownerActivity {
	start, end := yearBounds(year, zone)
	counts := map[string]ownerActivity{}
	for _, r := range rows {
		if r.Source != "github" || r.Actor != viewer || !isSelf(r, viewer) || !between(r.At, start, end) {
			continue
		}
		owner, repo, ok := strings.Cut(r.Group, "/")
		if !ok || owner == "" || repo == "" {
			continue
		}
		key := strings.ToLower(owner)
		n := counts[key]
		switch r.Kind {
		case "pr":
			n.PRs++
		case "review":
			n.Reviews++
		case "commit":
			n.Commits++
		default:
			continue
		}
		counts[key] = n
	}
	return counts
}

// Lists show up to seven rows in the deck. Keep every row in the local summary.
func addOwnerCards(s *summary, counts map[string]ownerActivity, viewer string, orgs []string, scores map[string]*int, reveal bool) {
	totals := map[string]int{}
	for name, n := range counts {
		totals[name] = n.PRs + n.Reviews + n.Commits
	}
	order := []string{}
	labels := map[string]string{viewer: "Personal"}
	next := 0
	for _, name := range slices.Concat([]string{viewer}, orgs, ranked(totals)) {
		if _, known := labels[name]; !known {
			labels[name] = numberedLabel(next, "Owner")
			next++
		}
		if reveal {
			labels[name] = name
		}
		if _, found := totals[name]; found {
			order = append(order, name)
			delete(totals, name)
		}
	}
	coverage := fmt.Sprintf("Collected activity from %d owners", len(order))
	if len(order) == 1 {
		coverage = "Collected activity from 1 owner"
	}
	if reveal && len(order) > 0 {
		coverage += " (" + strings.Join(order, ", ") + ")"
	}
	s.Notes = append(s.Notes, coverage+".")
	owners := map[string]ownerActivity{}
	c := card{ID: "orgs", Title: "Where you contributed", Layout: "list", Unit: "PRs / reviews given / commits by owner", Private: true}
	var other ownerActivity
	for i, name := range order {
		n := counts[name]
		owners[labels[name]] = n
		label := labels[name]
		if len(order) > 7 && i >= 6 {
			other.PRs += n.PRs
			other.Reviews += n.Reviews
			other.Commits += n.Commits
			if i < len(order)-1 {
				continue
			}
			n, label = other, "Other owners"
		}
		c.Items = append(c.Items, pair{label, fmt.Sprintf("%d / %d / %d", n.PRs, n.Reviews, n.Commits)})
	}
	s.Stats["owners"] = owners
	if len(order) > 0 {
		s.Cards = append(s.Cards, c)
	}
	addPercentiles(s, orgs, scores, labels)
}

func addPercentiles(s *summary, orgs []string, scores map[string]*int, labels map[string]string) {
	if len(orgs) == 0 {
		return
	}
	ranks := map[string]*int{}
	c := card{ID: "percentile", Title: "Your PR percentiles", Layout: "list", Unit: "Among active members of each organization", Private: true}
	for _, org := range orgs {
		label, score := labels[org], scores[org]
		ranks[label] = score
		value := "Unavailable"
		if score != nil {
			value = ordinal(*score)
			if len(orgs) == 1 {
				s.Stats["percentile"] = *score
			}
		} else {
			s.Notes = append(s.Notes, "No PR percentile available for "+label+".")
		}
		if len(c.Items) < 7 {
			c.Items = append(c.Items, pair{label, value})
		}
	}
	if len(orgs) > 7 {
		s.Notes = append(s.Notes, "The first seven percentiles appear in the deck. See summary.json for all organizations.")
	}
	s.Stats["percentiles"] = ranks
	s.Cards = append(s.Cards, c)
}
