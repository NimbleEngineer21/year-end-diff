package main

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCommitPagesKeepAttributionWithoutCachingMessageBodies(t *testing.T) {
	cache := responseCache{dir: t.TempDir(), scope: "fixture"}
	job := commitJob{name: "org/tool", window: window{at("2025-01-01T00:00:00Z"), at("2025-01-08T00:00:00Z")}}
	calls := 0
	a := fixtureAPI(func(r *http.Request) (int, string) {
		calls++
		body := requestFields(t, r)
		if str(body, "variables", "u") != "author" || str(body, "variables", "r") != "tool" {
			t.Fatal("unexpected scope")
		}
		if calls == 1 {
			return 200, `{"data":{"repository":{"defaultBranchRef":{"target":{"history":{"nodes":[{"oid":"a","messageHeadline":"release","message":"release\nfixture detail\nGenerated with Claude Code","authoredDate":"2025-01-03T00:00:00Z","parents":{"totalCount":2},"additions":14}],"pageInfo":{"hasNextPage":true,"endCursor":"page2"}}}}}}}`
		}
		if str(body, "variables", "c") != "page2" {
			t.Fatal("missing cursor or cache miss")
		}
		return 200, `{"data":{"repository":{"defaultBranchRef":{"target":{"history":{"nodes":[{"oid":"b","message":"fix: copilot support","authoredDate":"2025-01-02T00:00:00Z"}]}}}}}}`
	})
	for range 2 {
		rows, err := ghRepoCommits(a, job, "author", "me", cache)
		if err != nil || len(rows) != 2 || calls != 2 || !rows[0].Credit || !rows[0].IsMerge || rows[0].Additions != 14 || rows[1].Credit || !rows[1].CreditKnown {
			t.Fatal(rows, err)
		}
	}
	entries, err := os.ReadDir(cache.dir)
	if err != nil || len(entries) != 1 {
		t.Fatal(entries, err)
	}
	data, err := os.ReadFile(filepath.Join(cache.dir, entries[0].Name()))
	if err != nil || strings.Contains(string(data), "fixture detail") || strings.Contains(string(data), "Generated with Claude") {
		t.Fatal("cache contains full message or is unreadable")
	}
}

func TestReviewPagesDiscardUnsubmittedReviews(t *testing.T) {
	pr := object{"id": "pr1", "author": object{"login": "copilot", "__typename": "Bot"}, "reviews": object{"nodes": []any{object{"state": "PENDING", "submittedAt": "2025-02-03T12:00:00Z"}}, "pageInfo": object{"hasNextPage": true, "endCursor": "next"}}}
	a := fixtureAPI(func(r *http.Request) (int, string) {
		body := requestFields(t, r)
		if str(body, "variables", "id") != "pr1" || str(body, "variables", "c") != "next" {
			t.Fatal("wrong review query")
		}
		return 200, `{"data":{"node":{"reviews":{"nodes":[{"id":"a","state":"APPROVED","submittedAt":"2025-02-03T13:00:00Z","author":{"login":"Me"}},{"id":"b","state":"COMMENTED"}]}}}}`
	})
	rows, err := ghReviewRows(a, pr)
	if err != nil || len(rows) != 1 || rows[0].ID != "a" || rows[0].Actor != "me" || !rows[0].AppAuthor {
		t.Fatal(rows, err)
	}
}

func TestDirectPushPagesRestrictActorRefAndDates(t *testing.T) {
	dates := window{at("2025-01-01T00:00:00Z"), at("2026-01-01T00:00:00Z")}
	activity := []row{{Group: "Team/App", Actor: "me", At: dates.start, Repo: repositoryFacts{defaultRef: "main"}}}
	a := fixtureAPI(nil)
	calls := 0
	a.http.Transport = roundTripper(func(r *http.Request) (*http.Response, error) {
		calls++
		q := r.URL.Query()
		if r.URL.Path != "/repos/team/app/activity" || q.Get("actor") != "me" || q.Get("ref") != "refs/heads/main" {
			t.Error("wrong activity scope")
		}
		h := http.Header{"Link": {`<https://api.github.com/activity?after=page2>; rel="next"`}}
		body := `[
 {"id":1,"timestamp":"2026-01-01T00:00:00Z","activity_type":"push","ref":"refs/heads/main","actor":{"login":"me"}},
 {"id":2,"timestamp":"2025-09-01T00:00:00Z","activity_type":"pr_merge","ref":"refs/heads/main","actor":{"login":"me"}},
 {"id":3,"timestamp":"2025-09-01T00:00:00Z","activity_type":"push","ref":"refs/heads/topic","actor":{"login":"me"}},
 {"id":4,"timestamp":"2025-09-01T00:00:00Z","activity_type":"push","ref":"refs/heads/main","actor":{"login":"peer"}},
 {"id":5,"timestamp":"2025-09-01T00:00:00Z","activity_type":"push","ref":"refs/heads/main","actor":{"login":"Me"}}]`
		if q.Get("after") == "page2" {
			body = `[{"node_id":"six","timestamp":"2025-01-01T00:00:00Z","activity_type":"push","ref":"refs/heads/main","actor":{"login":"me"}},{"timestamp":"2024-12-31T00:00:00Z"}]`
		}
		return &http.Response{StatusCode: 200, Header: h, Request: r, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	got := ghDirectPushes(a, "me", activity, dates)
	if calls != 2 || len(got) != 2 || got[0].ID != "team/app:5" || got[1].ID != "team/app:six" {
		t.Fatal(calls, got)
	}
}
