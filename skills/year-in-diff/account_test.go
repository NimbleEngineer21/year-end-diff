package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestGitHubIssuesPreflight(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	t.Setenv("GITHUB_TOKEN", "fixture-token")
	t.Setenv("YID_GITHUB_ISSUES", "")
	for _, sources := range []string{"github", "github,github-issues", "github-issues"} {
		var out strings.Builder
		if err := preflight([]string{"--sources", sources}, &out); err != nil {
			t.Fatal(err)
		}
		var report struct{ Sources, Notes []string }
		if err := json.Unmarshal([]byte(out.String()), &report); err != nil {
			t.Fatal(err)
		}
		if strings.Join(report.Sources, ",") != sources || strings.Contains(out.String(), "fixture-token") {
			t.Fatal("unexpected preflight sources or token exposure")
		}
		if strings.Contains(strings.Join(report.Notes, " "), "--sources github,github-issues") != (sources == "github") {
			t.Errorf("incorrect issue guidance for %s", sources)
		}
	}
}

func TestLiveCoverageNotes(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	t.Setenv("GITHUB_TOKEN", "fixture-token")
	previous := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previous })
	http.DefaultTransport = fixtureAPI(func(*http.Request) (int, string) {
		return 200, `{"data":{"viewer":{"id":"1","login":"me","contributionsCollection":{"repositoryContributions":{"nodes":[]},"commitContributionsByRepository":[]},"repositories":{"nodes":[]}},"search":{"nodes":[]}}}`
	}).http.Transport
	for _, sources := range []string{"github", "github,github-issues"} {
		dir := t.TempDir()
		args := []string{"--sources", sources, "--data-dir", dir, "--year", "2026", "--no-cache", "--summary-only"}
		if sources != "github" {
			args = append(args, "--labels")
		}
		var out strings.Builder
		if err := live(args, &out); err != nil {
			t.Fatal(err)
		}
		var s summary
		if err := readJSON(filepath.Join(dir, "2026", "summary.json"), &s); err != nil {
			t.Fatal(err)
		}
		for _, hint := range []string{"--sources github,github-issues", "--labels"} {
			want := sources == "github"
			if strings.Contains(out.String(), hint) != want || strings.Contains(strings.Join(s.Notes, " "), hint) != want {
				t.Errorf("wrong coverage note for %s: %s", sources, hint)
			}
		}
	}
}

func TestNamedGitHubAccount(t *testing.T) {
	t.Setenv("GITHUB_TOKEN", "personal")
	run := func(input string, args ...string) (string, error) {
		if input != "" || !slices.Equal(args, []string{"gh", "auth", "token", "--hostname", "github.com", "--user", "engineer_org", "--no-refresh"}) {
			t.Fatal("unexpected account command")
		}
		return "work", nil
	}
	verify := func(headers map[string]string, user string) error {
		if headers["Authorization"] != "Bearer work" {
			t.Fatal("unexpected fallback")
		}
		return checkViewer(object{"login": "Engineer_Org"}, user)
	}
	got, missing, err := namedSources(nil, "engineer_org", run, verify)
	if err != nil || len(got) != 1 || got[0].name != "github" || got[0].secret != "work" || len(missing) > 0 {
		t.Fatal("expected only selected GitHub account")
	}
	for _, user := range []string{"--flag", "../file", "user@example.org", ""} {
		if _, _, err := namedSources(nil, user, run, verify); err == nil {
			t.Fatal("invalid login")
		}
	}
	if _, _, err := namedSources([]string{"github", "jira"}, "engineer_org", run, verify); err == nil {
		t.Fatal("mixed accounts")
	}
	if _, _, err := namedSources(nil, "engineer_org", run, func(_ map[string]string, user string) error {
		return checkViewer(object{"login": "personal"}, user)
	}); err == nil {
		t.Fatal("wrong identity accepted")
	}
	if _, _, err := namedSources(nil, "engineer_org", func(string, ...string) (string, error) {
		return "", errors.New("sensitive details")
	}, verify); err == nil || strings.Contains(err.Error(), "sensitive") {
		t.Fatal("missing account must stop without echoing command details")
	}
	dir := accountDir("base", "Engineer_Org")
	if dir == accountDir("base", "personal") || dir != accountDir("base", "engineer_org") || strings.Contains(dir, "engineer") {
		t.Fatal("account paths must be stable and distinct")
	}
}
