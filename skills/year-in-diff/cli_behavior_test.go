package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOfflineRoundTrip(t *testing.T) {
	dir := t.TempDir()
	file := func(name string) string { return filepath.Join(dir, name) }
	command := func(args ...string) string {
		t.Helper()
		var out bytes.Buffer
		if err := run(args, strings.NewReader("n\nq\n"), &out); err != nil {
			t.Fatal(args, err)
		}
		return out.String()
	}
	if !strings.Contains(command("help"), "play") || !strings.Contains(command("version"), version) {
		t.Fatal("missing CLI info")
	}
	command("demo", "--year", "2025", "--output-dir", dir, "--summary-only")
	if _, err := os.Stat(file("year-in-diff-demo.html")); !os.IsNotExist(err) {
		t.Fatal("summary-only created a deck")
	}
	summary := file("year-in-diff-demo-summary.json")
	pick := file("pick.json")
	if err := os.WriteFile(pick, []byte(`{"cards":[{"id":"totals","quip":"A custom ending"}]}`), 0600); err != nil {
		t.Fatal(err)
	}
	command("render", summary, "--selection", pick, "--output", file("preview.html"))
	for _, name := range []string{"preview.html", "preview.txt"} {
		b, err := os.ReadFile(file(name))
		if err != nil || !bytes.Contains(b, []byte("A custom ending")) {
			t.Fatalf("missing selected quip in %s: %v", name, err)
		}
	}
	if transcript := command("play", "--selection", pick, summary); !strings.Contains(transcript, "[2/3]") || !strings.Contains(transcript, "A custom ending") {
		t.Fatal(transcript)
	}
	command("demo", "--year", "2025", "--output-dir", dir)
	command("render", "--all-candidates", "--output", file("catalog.html"), summary)
	command("web-demo", "--year", "2025", "--output", file("site.html"), "--private-url", "https://private.example.org/", "--ko-fi", "example", "--posthog-token", "phc_test", "--posthog-region", "eu")
	b, err := os.ReadFile(file("site.html"))
	if err != nil || !bytes.Contains(b, []byte("https://private.example.org/")) {
		t.Fatal("missing private entry", err)
	}
	for _, args := range [][]string{
		{"unrecognized"}, {"login", "bogus"}, {"demo", "--year", "2000"}, {"render"}, {"render", summary, summary}, {"render", file("missing")}, {"play", summary, "--selection", file("missing")},
		{"web-demo", "--year", "2000"}, {"web-demo", "--ko-fi", "bad/user"}, {"web-demo", "--private-url", "http://example.org"},
		{"web-demo", "--posthog-token", "invalid"}, {"web-demo", "--posthog-token", "phc_test", "--posthog-region", "uk"},
	} {
		if err := run(args, strings.NewReader(""), io.Discard); err == nil {
			t.Errorf("accepted %v", args)
		}
	}
}

func TestExportRejectsCompanionCollisionBeforeWriting(t *testing.T) {
	for _, ext := range []string{".txt", ".TXT"} {
		out := filepath.Join(t.TempDir(), "existing"+ext)
		if err := os.WriteFile(out, []byte("keep me"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := export(demo(2025), out, nil, false, io.Discard); err == nil {
			t.Errorf("accepted %s output", ext)
		}
		if got, err := os.ReadFile(out); err != nil || string(got) != "keep me" {
			t.Errorf("overwrote existing %s output", ext)
		}
	}
}

func TestQuizNavigationRemembersAnswers(t *testing.T) {
	cards := []card{{Layout: "quiz", Options: []any{"left", "right"}, Answer: intPointer(1)}, {Layout: "cover", Title: "Done"}}
	var out bytes.Buffer
	if err := play(cards, strings.NewReader("p\n9\n1\n2\nn\np\nQ\n"), &out); err != nil {
		t.Fatal(err)
	}
	s := out.String()
	if strings.Count(s, "Correct.") != 1 || strings.Count(s, "See the answer above.") != 1 || strings.Count(s, "Answer: right") != 3 || strings.Count(s, "[2/2]") != 1 {
		t.Fatal(s)
	}
	if err := play(cards, strings.NewReader(""), io.Discard); err != nil {
		t.Fatal(err)
	}
}
