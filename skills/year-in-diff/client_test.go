package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func testTLS(t *testing.T, h http.HandlerFunc) (*api, *httptest.Server) {
	t.Helper()
	s := httptest.NewTLSServer(h)
	t.Cleanup(s.Close)
	a := newAPI(context.Background(), map[string]string{"Authorization": "Bearer fixture"})
	a.http.Transport = s.Client().Transport
	return a, s
}

func TestAPIRejectsPlainHTTPAndRedirects(t *testing.T) {
	var reached atomic.Int32
	a, s := testTLS(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/target" {
			reached.Add(1)
			return
		}
		http.Redirect(w, r, "/target", http.StatusTemporaryRedirect)
	})
	if _, err := a.call("http://"+strings.TrimPrefix(s.URL, "https://"), nil, nil, 1); err == nil {
		t.Fatal("accepted HTTP")
	}
	_, err := a.call(s.URL, nil, nil, 1)
	var status *apiError
	if !errors.As(err, &status) || status.Status != http.StatusTemporaryRedirect || reached.Load() != 0 {
		t.Fatalf("redirect handled incorrectly: %v, target requests %d", err, reached.Load())
	}
}

func TestHTTPRetryAndResponseLimit(t *testing.T) {
	for _, status := range []int{http.StatusTooManyRequests, http.StatusServiceUnavailable} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			var requests atomic.Int32
			a, s := testTLS(t, func(w http.ResponseWriter, r *http.Request) {
				if requests.Add(1) == 1 {
					w.Header().Set("Retry-After", "0")
					w.WriteHeader(status)
				}
				io.WriteString(w, `{"status":"ok"}`)
			})
			val, err := a.call(s.URL, nil, nil, 2)
			if err != nil || str(val, "status") != "ok" || requests.Load() != 2 {
				t.Fatalf("retry: %v %v", val, err)
			}
		})
	}
	a, s := testTLS(t, func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, `{}`)
		padding := strings.Repeat(" ", 64<<10)
		for i := 0; i <= maxResponseSize/len(padding); i++ {
			if _, err := io.WriteString(w, padding); err != nil {
				return
			}
		}
	})
	if _, err := a.call(s.URL, nil, nil, 1); err == nil || !strings.Contains(err.Error(), "32 MiB") {
		t.Fatalf("response cap: %v", err)
	}
}

func TestGitHubSecondaryLimitsWithOneTransientAttempt(t *testing.T) {
	for _, c := range []struct {
		name   string
		status int
		body   string
	}{
		{"http", http.StatusForbidden, `{"message":"You have exceeded a secondary rate limit."}`},
		{"graphql type", 200, `{"errors":[{"type":"RATE_LIMITED","message":"throttled"}]}`},
		{"graphql code", 200, `{"errors":[{"extensions":{"code":"RATE_LIMITED"}}]}`},
	} {
		t.Run(c.name, func(t *testing.T) {
			var requests atomic.Int32
			a, s := testTLS(t, func(w http.ResponseWriter, r *http.Request) {
				if requests.Add(1) == 1 {
					w.Header().Set("Retry-After", "0")
					w.WriteHeader(c.status)
					io.WriteString(w, c.body)
					return
				}
				io.WriteString(w, `{"data":{"viewer":{"id":"self"}}}`)
			})
			got, err := a.graphql(s.URL, ghViewer, nil, 1)
			if err != nil || str(got, "viewer", "id") != "self" || requests.Load() != 2 {
				t.Fatalf("rate retry: %v %v", got, err)
			}
		})
	}
}

func TestRateLimitsShareTheDeadlineAndRespectOneShot(t *testing.T) {
	reset := time.Now().Add(time.Hour).Truncate(time.Second)
	var requests atomic.Int32
	a, s := testTLS(t, func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(reset.Unix(), 10))
		io.WriteString(w, `{"errors":[{"type":"RATE_LIMITED"}]}`)
	})
	a.oneShot = true
	for range 2 {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		a.ctx = ctx
		_, err := a.graphql(s.URL, ghViewer, nil, 1)
		cancel()
		var limit *rateLimitError
		if !errors.As(err, &limit) || !limit.until.Equal(reset) {
			t.Fatalf("expected reset-aware error, got %v", err)
		}
	}
	if requests.Load() != 1 {
		t.Fatalf("sent a second request within the shared rate-limit window: %d", requests.Load())
	}
	h := http.Header{"Retry-After": {reset.UTC().Format(http.TimeFormat)}}
	if got, ok := retryAfter(h, time.Now()); !ok || !got.Equal(reset) {
		t.Fatalf("date-based retry: %v %t", got, ok)
	}
	a, s = testTLS(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(403)
		io.WriteString(w, `{"message":"Resource not accessible."}`)
	})
	_, err := a.call(s.URL, nil, nil, 2)
	var status *apiError
	if !errors.As(err, &status) || status.Status != 403 {
		t.Fatalf("auth error: %v", err)
	}
}

type roundTripper func(*http.Request) (*http.Response, error)

func (f roundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fixtureAPI(handler func(*http.Request) (int, string)) *api {
	a := newAPI(context.Background(), nil)
	a.http.Transport = roundTripper(func(r *http.Request) (*http.Response, error) {
		status, body := handler(r)
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
	})
	return a
}

func TestSearchSplitsSaturatedWindow(t *testing.T) {
	var ranges []string
	a := fixtureAPI(func(r *http.Request) (int, string) {
		var body object
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		filter := str(body, "variables", "q")
		ranges = append(ranges, filter)
		if len(ranges) == 1 {
			return 200, `{"data":{"search":{"issueCount":1000}}}`
		}
		return 200, fmt.Sprintf(`{"data":{"search":{"issueCount":1,"nodes":[{"id":"%d"}]}}}`, len(ranges))
	})
	start := at("2026-02-01T00:00:00Z")
	rows, err := ghSearch(a, ghJob{"is:pr author:self", "created", window{start, start.Add(4 * time.Second)}}, "... on PullRequest { id }")
	want := []string{
		"is:pr author:self created:2026-02-01T00:00:00Z..2026-02-01T00:00:03Z",
		"is:pr author:self created:2026-02-01T00:00:00Z..2026-02-01T00:00:01Z",
		"is:pr author:self created:2026-02-01T00:00:02Z..2026-02-01T00:00:03Z",
	}
	if err != nil || len(rows) != 2 || !slices.Equal(ranges, want) {
		t.Fatalf("split %v %v %v", rows, ranges, err)
	}
}

func TestRepeatedCursor(t *testing.T) {
	seen := map[string]bool{}
	if forward("next", seen) != nil || forward("next", seen) == nil || forward("", seen) == nil {
		t.Fatal("accepted invalid or repeated cursor")
	}
}

func TestGitHubReadRecovery(t *testing.T) {
	for _, mode := range []string{"short", "timeout", "upstream", "forbidden", "persistent"} {
		t.Run(mode, func(t *testing.T) {
			var calls atomic.Int32
			a := fixtureAPI(func(r *http.Request) (int, string) {
				if calls.Add(1) == 1 || mode == "persistent" {
					switch mode {
					case "upstream":
						return 502, "{}"
					case "timeout":
						return 200, `{"errors":[{"type":"TIMEOUT"}]}`
					case "forbidden":
						return 403, "{}"
					default:
						return 200, `{"data":{"search":{"issueCount":2,"nodes":[{"id":"a"}]}}}`
					}
				}
				return 200, `{"data":{"search":{"issueCount":2,"nodes":[{"id":"a"},{"id":"b"}]}}}`
			})
			start := at("2026-01-01T00:00:00Z")
			job := ghJob{"is:pr author:self", "created", window{start, start.Add(time.Hour)}}
			cache := responseCache{dir: t.TempDir(), scope: "test"}
			rows, err := ghSearchAll(a, []ghJob{job}, "id", cache)
			entries, readErr := os.ReadDir(cache.dir)
			if readErr != nil {
				t.Fatal(readErr)
			}
			if mode == "persistent" || mode == "forbidden" {
				if err == nil || len(entries) > 0 {
					t.Fatal("incomplete week cached")
				}
			} else if err != nil || len(rows) != 2 || len(entries) != 1 {
				t.Fatal(rows, err)
			}
			want := int32(2)
			if mode == "forbidden" {
				want = 1
			}
			if calls.Load() != want {
				t.Fatal(calls.Load())
			}
		})
	}
}

func TestLastQuotaUnitBlocksGraphQLReplay(t *testing.T) {
	for _, status := range []int{200, 502} {
		var calls atomic.Int32
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		a := newAPI(ctx, nil)
		a.http.Transport = roundTripper(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			headers := make(http.Header)
			headers.Set("X-RateLimit-Remaining", "0")
			headers.Set("X-RateLimit-Reset", strconv.FormatInt(time.Now().Add(time.Hour).Unix(), 10))
			return &http.Response{StatusCode: status, Header: headers, Body: io.NopCloser(strings.NewReader(`{"errors":[{"type":"TIMEOUT"}]}`)), Request: r}, nil
		})
		_, err := a.graphql(ghURL, ghViewer, nil, 1)
		cancel()
		var limit *rateLimitError
		if !errors.As(err, &limit) || calls.Load() != 1 {
			t.Fatal(status, err, calls.Load())
		}
	}
}
