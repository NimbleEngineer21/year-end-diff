package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestOwnerBreakdown(t *testing.T) {
	now := at("2026-03-01T09:00:00Z")
	rows := []row{
		{Kind: "pr", Actor: "me", Group: "Me/tools", Source: "github", At: now},
		{Kind: "commit", Actor: "me", Group: "Hidden/tools", Source: "github", At: now},
		{Kind: "review", Actor: "me", Target: "helper[bot]", Group: "HIDDEN/tools", Source: "github", At: now},
		{Kind: "review", Actor: "peer", Target: "me", Group: "other/tools", Source: "github", At: now},
		{Kind: "review", Actor: "me", Target: "me", Group: "other/tools", Source: "github", At: now},
		{Kind: "commit", Actor: "me", Group: "other/tools", Source: "github", At: at("2027-01-01T00:00:00Z")},
		{Kind: "pr", Actor: "other", Group: "other/tools", Source: "github", At: now},
	}
	counts := ownerCounts(rows, "me", 2026, time.UTC)
	if len(counts) != 2 || counts["me"] != (ownerActivity{PRs: 1}) || counts["hidden"] != (ownerActivity{Reviews: 1, Commits: 1}) {
		t.Fatal(counts)
	}
	for i := 0; i < 7; i++ {
		counts[fmt.Sprintf("extra%d", i)] = ownerActivity{Commits: 1}
	}
	s := summary{Stats: object{}}
	score := 80
	addOwnerCards(&s, counts, "me", []string{"hidden"}, map[string]*int{"hidden": &score}, false)
	c, _ := lookup(s, "orgs")
	if len(c.Items) != 7 || c.Items[0] != (pair{"Personal", "1 / 0 / 0"}) || c.Items[1] != (pair{"Owner A", "0 / 1 / 1"}) || c.Items[6] != (pair{"Other owners", "0 / 0 / 3"}) || s.Stats["percentile"] != 80 || len(s.Stats["owners"].(map[string]ownerActivity)) != 9 {
		t.Fatalf("%+v", s)
	}
}

func TestAgentCommitsSplitAndPage(t *testing.T) {
	start := at("2026-01-01T00:00:00Z")
	const hit = `{"author":{"login":"build[bot]"},"commit":{"author":{"date":"2026-01-01T00:00:00Z"}},"sha":"one"}`
	var calls []string
	a := fixtureAPI(func(r *http.Request) (int, string) {
		q := r.URL.Query()
		calls = append(calls, q.Get("q")+" "+q.Get("page"))
		switch len(calls) {
		case 1:
			return 200, `{"total_count":3670}`
		case 2:
			return 200, `{"total_count":101,"items":[` + strings.Repeat(hit+",", 99) + hit + "]}"
		case 3:
			return 200, `{"total_count":101,"items":[` + strings.Replace(hit, "one", "two", 1) + "]}"
		default:
			return 200, `{"total_count":0,"items":[]}`
		}
	})
	seen := map[string]bool{}
	if err := agentCommits(a, "build[bot]", window{start, start.Add(4 * time.Second)}, seen); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 2 || len(calls) != 4 || !strings.HasSuffix(calls[2], "00:00:01Z 2") || !strings.Contains(calls[3], "00:00:02Z..") {
		t.Fatal(calls, seen)
	}
}

func TestLiveGitHubBreakdowns(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	t.Setenv("GITHUB_TOKEN", "fixture-token")
	previous := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previous })
	const pull = `{"id":"p1","createdAt":"2026-01-02T00:00:00Z","author":{"login":"pilot-private"},"repository":{"nameWithOwner":"secret-org/tools"}}`
	const app = `{"id":"p2","createdAt":"2026-01-02T00:00:00Z","author":{"login":"secret-app","__typename":"Bot"},"repository":{"nameWithOwner":"pilot-private/tools"},"reviews":{"nodes":[{"id":"r1","author":{"login":"pilot-private"},"submittedAt":"2026-01-03T00:00:00Z"},{"id":"r2","author":{"login":"pilot-private"},"submittedAt":"2026-01-04T00:00:00Z"}]}}`
	const commit = `{"author":{"login":"Secret-App[bot]"},"commit":{"author":{"date":"2026-04-05T12:00:00Z"}},"sha":"secret-sha"}`
	incomplete := false
	var commits, issues int
	http.DefaultTransport = fixtureAPI(func(r *http.Request) (int, string) {
		if r.URL.Path == "/search/commits" {
			commits++
			if incomplete {
				return 200, `{"incomplete_results":true,"total_count":0,"items":[]}`
			}
			if !strings.HasPrefix(r.URL.Query().Get("q"), "author:secret-app[bot] ") {
				return 200, `{"total_count":0,"items":[]}`
			}
			return 200, `{"total_count":3,"items":[` + commit + "," + strings.Replace(commit, "Secret-App", "dependabot", 1) + "," + strings.Replace(commit, "2026", "2025", 1) + "]}"
		}
		var body object
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return 400, ""
		}
		q := str(body, "variables", "q")
		nodes := ""
		switch {
		case strings.Contains(str(body, "query"), "membersWithRole"):
			return 200, `{"data":{"organization":{"membersWithRole":{"nodes":[{"login":"pilot-private"},{"login":"private-peer"}]}}}}`
		case strings.HasPrefix(q, "is:pr org:secret-org "), strings.HasPrefix(q, "is:pr author:pilot-private created:2026-01-01"):
			nodes = pull
		case strings.HasPrefix(q, "is:pr reviewed-by:pilot-private"):
			nodes = app
		case strings.HasPrefix(q, "is:issue author:secret-app[bot] "):
			issues++
			nodes = `{"id":"t1","createdAt":"2026-02-01T00:00:00Z","author":{"login":"secret-app","__typename":"Bot"}}`
		case strings.HasPrefix(q, "is:pr author:secret-app[bot] "):
			nodes = app + "," + app + "," + pull + "," + strings.ReplaceAll(app, "secret-app", "dependabot") + "," + strings.ReplaceAll(app, "2026", "2025")
		}
		return 200, `{"data":{"viewer":{"id":"1","login":"pilot-private","contributionsCollection":{"repositoryContributions":{"nodes":[]},"commitContributionsByRepository":[]},"repositories":{"nodes":[]}},"search":{"nodes":[` + nodes + `]}}}`
	}).http.Transport
	dir := t.TempDir()
	path := filepath.Join(dir, "2026", "summary.json")
	args := []string{"--data-dir", dir, "--output-dir", dir, "--year", "2026", "--timezone", "UTC", "--no-cache", "--sources", "github", "--org", "secret-org,other-org", "--org", "SECRET-ORG"}
	var out strings.Builder
	if err := live(args, &out); err != nil {
		t.Fatal(err)
	}
	var initial summary
	if err := readJSON(path, &initial); err != nil {
		t.Fatal(err)
	}
	rank, _ := lookup(initial, "percentile")
	if len(rank.Items) != 2 || rank.Items[0] != (pair{"Owner A", "50th"}) || rank.Items[1] != (pair{"Owner B", "Unavailable"}) || commits != 0 || initial.Stats["agents"] != nil || !strings.Contains(out.String(), "Collected activity from 2 owners") {
		t.Fatalf("%v %s", rank, out.String())
	}
	args = append(args, "--agents", "Secret-App[bot],second-worker", "--agents", "secret-app[bot]")
	if err := live(args, &out); err != nil {
		t.Fatal(err)
	}
	if issues != 0 || commits != 2 {
		t.Fatalf("%d issue and %d commit queries", issues, commits)
	}
	args = append(args, "--sources", "github,github-issues")
	if err := live(args, &out); err != nil {
		t.Fatal(err)
	}
	var s summary
	if err := readJSON(path, &s); err != nil {
		t.Fatal(err)
	}
	agent := asObject(field(s.Stats, "agents", "Agent A"))
	if issues != 1 || number(agent["tickets"]) != 1 || number(agent["commits"]) != 1 || number(agent["prs"]) != 1 || number(s.Stats["prs"]) != 1 || number(s.Stats["reviews_given"]) != 2 || number(s.Stats["agent_prs_reviewed"]) != 1 {
		t.Fatalf("%+v", s.Stats)
	}
	before, _ := lookup(initial, "share")
	after, _ := lookup(s, "share")
	if !slices.Equal(before.Items, after.Items) || len(after.Items) == 0 {
		t.Fatal(before, after)
	}
	for _, name := range []string{path, filepath.Join(dir, "year-in-diff-2026.html"), filepath.Join(dir, "year-in-diff-2026.txt")} {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, sensitive := range []string{"secret-", "pilot-private", "second-worker", "private-peer", "other-org", "fixture-token"} {
			if strings.Contains(strings.ToLower(string(data)+out.String()), sensitive) {
				t.Errorf("%s leaked %s", name, sensitive)
			}
		}
		if !strings.Contains(string(data), "Agent A") || !strings.Contains(string(data), "Owner A") {
			t.Errorf("masked cards missing from %s", name)
		}
	}
	if err := live(append(args, "--labels"), &out); err != nil {
		t.Fatal(err)
	}
	saved, _ := os.ReadFile(path)
	if !strings.Contains(string(saved), "secret-app[bot]") || !strings.Contains(out.String(), "secret-org") || strings.Contains(string(saved), "private-peer") {
		t.Fatal("incorrect label scope")
	}
	incomplete = true
	if err := live(args, &out); err == nil || strings.Contains(err.Error(), "secret-app") {
		t.Fatal(err)
	}
	if err := live(append(args, "--agents", "Pilot-private"), &out); err == nil || !strings.Contains(err.Error(), "own GitHub login") {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(path); string(data) != string(saved) {
		t.Fatal("failed fetch replaced good summary")
	}
}

func TestBreakdownFlagsRejectBadInput(t *testing.T) {
	for _, value := range []string{"", "one,", "one, ,two", "app/foo", "foo[bot][bot]", "x org:y", "@name"} {
		var logins []string
		if loginList(&logins, agentLogin)(value) == nil || loginList(&logins, orgName.MatchString)(value) == nil {
			t.Errorf("accepted %q", value)
		}
	}
}
