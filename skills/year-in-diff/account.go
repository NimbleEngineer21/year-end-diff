package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"flag"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Managed GitHub accounts may contain an underscore. Do not apply the
// narrower public profile validator or forward a work login to Pages.
var accountLogin = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$")

func accountFlag(f *flag.FlagSet) *string {
	var login string
	f.Func("github-user", "Verify a specific github.com account in GitHub CLI (GitHub sources only)", func(value string) error {
		if value == "" {
			return errors.New("a GitHub account is required")
		}
		login = value
		return nil
	})
	return &login
}

func accountSources(names []string, user string) ([]source, map[string]string, error) {
	if user == "" {
		return detect(names)
	}
	return namedSources(names, user, command, verifyViewer)
}

func verifyViewer(headers map[string]string, user string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	viewer, err := identify(newAPI(ctx, headers), "github", providerConfig{}, 1)
	if err != nil {
		return errors.New("could not verify GitHub account. Check your connection, GitHub CLI authorization and enterprise SSO session")
	}
	return checkViewer(viewer, user)
}

func checkViewer(viewer object, user string) error {
	if !strings.EqualFold(str(viewer, "login"), user) {
		return errors.New("GitHub returned a different account. Check gh auth status and any environment overrides")
	}
	return nil
}

func namedSources(names []string, user string, run func(string, ...string) (string, error), verify func(map[string]string, string) error) ([]source, map[string]string, error) {
	if !accountLogin.MatchString(user) {
		return nil, nil, errors.New("enter the GitHub account login without @ or a domain")
	}
	if len(names) == 0 {
		names = []string{"github"}
	}
	for _, name := range names {
		if name != "github" && name != "github-issues" {
			return nil, nil, errors.New("--github-user supports only github and github-issues to keep accounts separate")
		}
	}
	token, err := run("", "gh", "auth", "token", "--hostname", "github.com", "--user", user, "--no-refresh")
	if err != nil || token == "" {
		return nil, nil, errors.New("selected account unavailable. Check gh auth status for github.com, update GitHub CLI and authorize it through SSO")
	}
	// Bind the exact verified credential for this run. Never switch the
	// active account or fall back to the default provider lookup.
	headers, err := authorization("github", token, providerConfig{})
	if err != nil {
		return nil, nil, err
	}
	if err := verify(headers, user); err != nil {
		return nil, nil, err
	}
	var sources []source
	seen := map[string]bool{}
	for _, name := range names {
		if !seen[name] {
			sources = append(sources, source{name, "github", token, providerConfig{}, headers})
			seen[name] = true
		}
	}
	return sources, map[string]string{}, nil
}

func accountDir(home, user string) string {
	id := sha256.Sum256([]byte(strings.ToLower(user)))
	return filepath.Join(home, "accounts", fmt.Sprintf("%x", id[:12]))
}
