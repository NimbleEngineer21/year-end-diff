package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func requestFields(t *testing.T, r *http.Request) object {
	t.Helper()
	var fields object
	if err := json.NewDecoder(r.Body).Decode(&fields); err != nil {
		t.Fatal(err)
	}
	return fields
}

func TestLinearAssignedAndCreatedAcrossPages(t *testing.T) {
	a := fixtureAPI(func(r *http.Request) (int, string) {
		body := requestFields(t, r)
		query := str(body, "query")
		if query == linearViewer {
			return 200, `{"data":{"viewer":{"id":"me"}}}`
		}
		for _, part := range []string{`assignee:{id:{eq:"me"`, `creator:{id:{eq:"me"`, "includeArchived:true", `completedAt:{gte:"2025-01-01",lt:"2026-01-01"`} {
			if !strings.Contains(query, part) {
				t.Errorf("missing %s", part)
			}
		}
		switch str(body, "variables", "c") {
		case "":
			return 200, `{"data":{"issues":{"nodes":[{"id":"a","createdAt":"2025-05-02T00:00:00Z","team":{"key":"OPS"}}],"pageInfo":{"hasNextPage":true,"endCursor":"second"}}}}`
		case "second":
			return 200, `{"data":{"issues":{"nodes":[{"id":"b","completedAt":"2025-06-01T00:00:00Z"}]}}}`
		default:
			t.Fatal("unexpected cursor")
			return 400, ""
		}
	})
	got, err := linearFetch(a, "2025-01-01", "2026-01-01")
	if err != nil || got.Identity != "me" || len(got.Rows) != 2 || got.Rows[0].Group != "OPS" || got.Rows[1].Actor != "me" || got.Rows[1].Done.IsZero() {
		t.Fatal(got, err)
	}
}

func TestConfluenceEditsStayOnSelectedSite(t *testing.T) {
	c := providerConfig{site: "https://team.atlassian.net/wiki"}
	a := fixtureAPI(func(r *http.Request) (int, string) {
		if r.URL.Host != "team.atlassian.net" {
			t.Fatal("sent request to unselected site")
		}
		if r.URL.Path == "/wiki/rest/api/user/current" {
			return 200, `{"accountId":"me"}`
		}
		if r.URL.Path != "/wiki/rest/api/search" || !strings.Contains(r.URL.Query().Get("cql"), "contributor = currentUser()") {
			t.Fatal("lost page filter")
		}
		if r.URL.Query().Get("cursor") == "two" {
			return 200, `{"results":[{"content":{"id":"2","version":{"by":{"accountId":"me"},"when":"2025-08-02T00:00:00Z"},"space":{"key":"DOC"}}}]}`
		}
		return 200, `{"results":[{"content":{"id":"1","history":{"createdBy":{"accountId":"me"},"createdDate":"2025-06-01T00:00:00Z"}}},{"content":{"id":"other","version":{"by":{"accountId":"peer"},"when":"2025-07-02T00:00:00Z"}}}],"_links":{"next":"https://elsewhere.invalid/redirect?cursor=two"}}`
	})
	got, err := confluenceFetch(a, c, "2025-01-01", "2026-01-01", at("2025-01-01T00:00:00Z"))
	if err != nil || got.Identity != "me" || len(got.Rows) != 2 || got.Rows[0].ID != "1" || got.Rows[1].Group != "DOC" || got.Rows[1].At.Month() != 8 {
		t.Fatal(got, err)
	}
}

func TestNotionOwnerAndWorkspaceSearch(t *testing.T) {
	for _, viewer := range []string{`{"type":"person","id":"AA-BB"}`, `{"bot":{"owner":{"user":{"id":"aa-bb"}}}}`, `{"type":"bot"}`} {
		a := fixtureAPI(func(r *http.Request) (int, string) {
			if r.URL.Path == "/v1/users/me" {
				return 200, viewer
			}
			body := requestFields(t, r)
			if str(body, "filter", "value") != "page" {
				t.Fatal("missing page filter")
			}
			if str(body, "start_cursor") == "two" {
				return 200, `{"results":[{"id":"edit","last_edited_by":{"id":"AABB"},"last_edited_time":"2025-06-01T00:00:00Z"}]}`
			}
			return 200, `{"results":[
 {"id":"original","created_by":{"id":"aa-bb"},"created_time":"2025-05-01T00:00:00Z","parent":{"type":"page_id","page_id":"folder"}},
 {"id":"deleted","in_trash":true,"created_by":{"id":"aa-bb"},"created_time":"2025-05-01T00:00:00Z"},
 {"id":"old","archived":true,"created_by":{"id":"aa-bb"},"created_time":"2025-05-01T00:00:00Z"},
 {"id":"other","created_by":{"id":"peer"},"created_time":"2025-05-01T00:00:00Z"}],"has_more":true,"next_cursor":"two"}`
		})
		got, err := notionFetch(a, providerConfig{userID: "aabb"}, at("2025-01-01T00:00:00Z"))
		if err != nil || got.Identity != "aabb" || len(got.Rows) != 2 || got.Rows[0].Group != "folder" || got.Rows[1].ID != "edit" || got.Rows[1].Group != "workspace" {
			t.Fatal(got, err)
		}
	}
}

func TestProviderFailuresDoNotReturnPartialMetrics(t *testing.T) {
	start := at("2025-01-01T00:00:00Z")
	for _, tc := range []struct {
		name, viewer, page string
		fetch              func(*api) (result, error)
	}{
		{"linear", `{"data":{"viewer":{"id":"me"}}}`, `{"data":{"issues":{"nodes":[{"id":"x"}],"pageInfo":{"hasNextPage":true,"endCursor":"same"}}}}`, func(a *api) (result, error) { return linearFetch(a, "2025", "2026") }},
		{"notion", `{"type":"person","id":"me"}`, `{"has_more":true,"next_cursor":"same"}`, func(a *api) (result, error) { return notionFetch(a, providerConfig{}, start) }},
		{"confluence", `{"accountId":"me"}`, `{"_links":{"next":"?cursor=same"}}`, func(a *api) (result, error) {
			return confluenceFetch(a, providerConfig{site: "https://team.atlassian.net"}, "2025", "2026", start)
		}},
	} {
		for _, reason := range []string{"unavailable", "unknown viewer", "denied", "loop"} {
			t.Run(tc.name+"/"+reason, func(t *testing.T) {
				calls := 0
				a := fixtureAPI(func(*http.Request) (int, string) {
					calls++
					if calls > 3 {
						t.Fatal("pagination loop")
					}
					if calls == 1 {
						if reason == "unavailable" {
							return 401, `{}`
						}
						if reason == "unknown viewer" {
							return 200, `{"data":{}}`
						}
						return 200, tc.viewer
					}
					if reason == "denied" {
						return 403, `{}`
					}
					return 200, tc.page
				})
				got, err := tc.fetch(a)
				if err == nil || len(got.Rows) > 0 || reason == "loop" && !strings.Contains(err.Error(), "cursor") {
					t.Fatal(got, err)
				}
			})
		}
	}
}

func TestProviderAuthorizationSchemes(t *testing.T) {
	for _, tc := range []struct{ name, token, want string }{
		{"github", "example", "Bearer example"}, {"notion", "example", "Bearer example"},
		{"linear", "lin_api_example", "lin_api_example"}, {"linear", "oauth", "Bearer oauth"},
		{"jira", "key", "Basic YTprZXk="}, {"confluence", "key", "Basic YTprZXk="},
	} {
		headers, err := authorization(tc.name, tc.token, providerConfig{email: "a"})
		if err != nil || headers["Authorization"] != tc.want || tc.name == "notion" && headers["Notion-Version"] != notionVersion {
			t.Errorf("wrong authorization for %s", tc.name)
		}
	}
	for _, provider := range []string{"confluence", "jira"} {
		if _, err := authorization(provider, "example", providerConfig{}); err == nil {
			t.Errorf("missing email for %s", provider)
		}
	}
}
