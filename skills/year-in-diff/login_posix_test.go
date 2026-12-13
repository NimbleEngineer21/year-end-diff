//go:build !windows

package main

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Keep every external tool, credential and clipboard operation inside the fixture.
func TestLoginUsesOnlyValidatedCredentials(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GITHUB_TOKEN", "")
	const value = "ghp_0123456789012345678901234"
	tool := func(name, body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"pbpaste", "wl-paste"} {
		tool(name, "echo "+value)
	}
	for _, name := range []string{"pbcopy", "wl-copy"} {
		tool(name, `echo cleared > "$HOME/cleared"`)
	}
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	ok := false
	http.DefaultTransport = fixtureAPI(func(r *http.Request) (int, string) {
		if r.URL.String() != ghURL || r.Header.Get("Authorization") != "Bearer "+value {
			t.Fatal("wrong identity check")
		}
		if !ok {
			return 200, `{"data":{"viewer":{}}}`
		}
		return 200, `{"data":{"viewer":{"id":"1","login":"sample"}}}`
	}).http.Transport
	var out bytes.Buffer
	cleared := filepath.Join(os.Getenv("HOME"), "cleared")
	if err := login([]string{"github"}, &out); err == nil || getToken("github") != "" {
		t.Fatal("accepted unidentified viewer")
	}
	if _, err := os.Stat(cleared); !os.IsNotExist(err) {
		t.Fatal("cleared clipboard after failed validation")
	}
	ok = true
	if err := login([]string{"github"}, &out); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(cleared); err != nil || getToken("github") != value || strings.Contains(out.String(), value) {
		t.Fatal("login did not store, clear and redact correctly")
	}
	t.Setenv("GITHUB_TOKEN", " environment ")
	if getToken("github") != "environment" {
		t.Fatal("file overrode environment")
	}
	tool("gh", "echo "+value)
	if getToken("github") != value {
		t.Fatal("gh credential did not win")
	}
	if _, _, err := accountSources(nil, "Sample"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := accountSources(nil, "someone-else"); err == nil {
		t.Fatal("wrong named account accepted")
	}
}

func TestStoredTokenPreference(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	t.Setenv("HOME", t.TempDir())
	t.Setenv("NOTION_TOKEN", "")
	for _, name := range []string{"security", "secret-tool"} {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\necho example\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if location, err := saveToken("notion", "example"); err != nil || location != "OS credential store" || getToken("notion") != "example" {
		t.Fatal("missing simulated credential")
	}
	if _, err := os.Stat(baseDir()); !os.IsNotExist(err) {
		t.Fatal("unexpected fallback file")
	}
}
