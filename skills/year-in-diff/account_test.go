package main

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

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
