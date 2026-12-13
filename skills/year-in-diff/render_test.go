package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBrowserFixtures(t *testing.T) {
	dir := os.Getenv("YID_FIXTURE_DIR")
	if dir == "" {
		dir = t.TempDir()
	}
	s := demo(2026)
	build := func(file string, value summary, all bool) {
		t.Helper()
		cards, err := renderDeck(value, filepath.Join(dir, file+".html"), nil, all)
		if err != nil {
			t.Fatal(err)
		}
		if file == "demo" && (len(cards) < 12 || len(cards) > 18) {
			t.Fatalf("invalid demo size %d", len(cards))
		}
	}
	build("demo", s, false)
	build("catalog", s, true)
	if err := run([]string{"web-demo", "--output", filepath.Join(dir, "site.html"), "--ko-fi", "fixture-support"}, strings.NewReader(""), os.Stdout); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"web-demo", "--output", filepath.Join(dir, "site-hosted.html"), "--public-url", "https://yearenddiff.dev/"}, strings.NewReader(""), os.Stdout); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"web-demo", "--output", filepath.Join(dir, "site-analytics.html"), "--ko-fi", "fixture-support",
		"--posthog-token", "phc_fixture", "--posthog-region", "eu", "--private-url", "https://private.example.test/"}, strings.NewReader(""), os.Stdout); err != nil {
		t.Fatal(err)
	}
	base := s
	base.Cards = []card{{ID: "zeros", Title: "Nothing on the axis", Layout: "hist", Bins: make([]float64, 24)},
		{ID: "empty", Title: "Empty series", Layout: "hist"},
		{ID: "zero_bars", Title: "Nothing to count", Layout: "bars", Items: []pair{{"Zero", 0}, {"Invalid", math.NaN()}}}}
	build("edge", base, false)
	base.Cards = []card{
		{ID: "repo_lifecycle", Title: "The life of your repos", Layout: "bars", Items: []pair{{"Created", 1}, {"Quiet", 1366}, {"Archived", 0}}},
		{ID: "monthly", Title: "A year in motion", Layout: "hist", Bins: []float64{0, 4, 18, 1169, 10, 100, 80, 400, 90, 204, 12, 30}, Unit: "Activity by month"},
		{ID: "outside_repos", Title: "Beyond your personal repos", Layout: "bars", Items: []pair{{"Repositories", 16}, {"PRs, reviews, and commits", 1366}, {"Licensed public repositories", 8}}},
		{ID: "share", Title: "Your year", Layout: "share", Items: []pair{{"Reviews given", 4}, {"Commits", 1366}}},
	}
	build("charts", base, false)
	breakdowns := summary{Year: 2026, Stats: object{"prs": 1430}}
	owners := map[string]ownerActivity{"viewer": {PRs: 1002, Reviews: 12, Commits: 1234}}
	ranks := map[string]*int{}
	agents := map[string]agentActivity{}
	var orgs, logins []string
	for i := 0; i < 8; i++ {
		org, login := fmt.Sprintf("studio-%d", i), fmt.Sprintf("builder-%d[bot]", i)
		orgs = append(orgs, org)
		logins = append(logins, login)
		owners[org] = ownerActivity{PRs: 243, Reviews: 1111, Commits: 6789}
		score, tickets := 50+i, 1050+i
		ranks[org] = &score
		agents[login] = agentActivity{PRs: 1835, Commits: 4321, Tickets: &tickets}
	}
	addOwnerCards(&breakdowns, owners, "viewer", orgs, ranks, false)
	addAgentCards(&breakdowns, nil, "viewer", logins, agents, window{}, false)
	if len(breakdowns.Stats["percentiles"].(map[string]*int)) != 8 || len(breakdowns.Stats["agents"].(map[string]agentActivity)) != 8 {
		t.Fatal("overflow rows missing from the summary")
	}
	build("breakdowns", breakdowns, false)
	long := "very-wide-repository-name-" + strings.Repeat("W", 400)
	rows := make([]pair, 7)
	for i := range rows {
		rows[i] = pair{long, i}
	}
	base.Cards = []card{{ID: "metric", Title: long, Layout: "metric", Value: long, Unit: long},
		{ID: "bars", Title: long, Layout: "bars", Items: rows}, {ID: "rows", Title: long, Layout: "list", Items: rows},
		{ID: "poem", Title: long, Layout: "poem", Lines: []string{long, long, long}, Quip: long}}
	build("long", base, false)
	mark := `<script>window.fixtureExecuted = true</script><img src=x onerror="window.fixtureExecuted=true">`
	base.Cards = []card{{ID: "xss", Title: mark, Layout: "metric", Value: mark, Unit: mark},
		{ID: "notes", Title: "Notes", Layout: "poem", Lines: []string{mark}, Quip: mark}}
	build("xss", base, false)
	html, err := os.ReadFile(filepath.Join(dir, "xss.html"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(html), mark) || !strings.Contains(string(html), "static-deck") {
		t.Fatal("unsafe or missing static fallback")
	}
}

func TestSmallCountsInTerminal(t *testing.T) {
	for _, c := range []card{
		{ID: "hist", Layout: "hist", Bins: []float64{0, 4, 18, 1169}},
		{ID: "bars", Layout: "bars", Items: []pair{{"zero", 0}, {"tiny", 4}, {"small", 18}, {"max", 1169}}},
	} {
		rows := strings.Split(strings.TrimSpace(asciiCard(c, false)), "\n")
		if len(rows) != 4 || strings.Contains(rows[0], "#") || !strings.HasSuffix(rows[1], "4  #") || !strings.HasSuffix(rows[2], "18  #") {
			t.Errorf("unexpected %s bars: %q", c.ID, rows)
		}
	}
	legacy, err := cleanCard(card{ID: "outside_repos", Layout: "bars", Items: []pair{{"Repositories", 16}, {"Events", 1366}}}, 0)
	if err != nil || legacy.Layout != "list" || !strings.Contains(asciiCard(legacy, false), "Events: 1366") {
		t.Fatal("mixed units in legacy summary")
	}
}

func TestEncoreExcludesSelectedAndPrivateCards(t *testing.T) {
	s := summary{Cards: []card{
		{ID: "cover", Layout: "cover"},
		{ID: "used", Layout: "metric"},
		{ID: "extra", Layout: "metric"},
		{ID: "private", Layout: "metric", Private: true},
		{ID: "share", Layout: "share"},
	}}
	got := additionalCards(s, s.Cards[:2])
	if len(got) != 1 || got[0].ID != "extra" {
		t.Fatalf("encore cards = %+v", got)
	}
	path := filepath.Join(t.TempDir(), "selected.html")
	if _, err := renderDeck(s, path, &selection{Cards: []choice{{ID: "used"}}}, false); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(path)
	if err != nil || strings.Contains(string(body), `"id":"extra"`) || strings.Contains(string(body), `"id":"private"`) {
		t.Fatal("a selection included data from unselected cards", err)
	}
}

func TestLegacyRenderingInputs(t *testing.T) {
	if got := text("a\r\nb", 10); got != "a b" {
		t.Errorf("control run: %q", got)
	}
	if got := asciiOnly("é 🌍"); got != `\xe9 \U0001f30d` {
		t.Errorf("ASCII escapes: %q", got)
	}
	bars, err := cleanCard(card{ID: "b", Title: "Bar test", Layout: "bars", Items: []pair{{"Top", 4}, {"Smaller", 3}}, Lines: []string{"wrong"}}, 0)
	if err != nil {
		t.Fatal(err)
	}
	rendered := asciiCard(bars, false)
	lines := strings.Split(rendered, "\n")
	want := fmt.Sprintf("%-36s %5s  %s", "Smaller", "3", strings.Repeat("#", 16))
	if len(bars.Lines) != 0 || len(lines) != 4 || lines[3] != want {
		t.Fatalf("expected the second bar to be %q, got:\n%s", want, rendered)
	}
	if _, err := cleanCard(card{ID: "quiz", Layout: "quiz", Options: []any{1, 2}}, 0); err == nil {
		t.Fatal("quiz without answer passed")
	}
	var pick selection
	if err := json.Unmarshal([]byte(`{"cards":[{"id":"metric","quip":123,"lines":[1]}]}`), &pick); err != nil {
		t.Fatal(err)
	}
	if pick.Cards[0].Quip != nil || len(pick.Cards[0].Lines) != 0 {
		t.Fatal("invalid customizations were retained")
	}
	var histogram card
	if err := json.Unmarshal([]byte(`{"id":"hist","layout":"hist","bins":[1.5]}`), &histogram); err != nil {
		t.Fatal(err)
	}
	histogram, err = cleanCard(histogram, 0)
	if err != nil || histogram.Bins[0] != 1.5 {
		t.Fatalf("fractional bin did not survive: %v, %v", histogram, err)
	}
	var many summary
	for i := 0; i < 20; i++ {
		many.Cards = append(many.Cards, card{ID: fmt.Sprint(i), Layout: "cover"})
	}
	got, err := choose(many, nil, false)
	if err != nil || len(got) != 18 || got[17].ID != "19" {
		t.Fatalf("legacy coverless deck selection: %v, %v", got, err)
	}
}

func TestHostedMetadata(t *testing.T) {
	dir := t.TempDir()
	out := filepath.Join(dir, "index.html")
	build := func(home string) error {
		return run([]string{"web-demo", "--output", out, "--public-url", home}, strings.NewReader(""), os.Stdout)
	}
	for _, bad := range []string{"http://site.test/", "https://user:pass@site.test/", "https://site.test/?u=alex", "https://site.test/#bio", "javascript:alert(1)", "https://site.test/player"} {
		if build(bad) == nil {
			t.Errorf("accepted invalid public URL %q", bad)
		}
	}
	readHead := func() string {
		t.Helper()
		page, err := os.ReadFile(out)
		if err != nil {
			t.Fatal(err)
		}
		head, _, ok := strings.Cut(string(page), "</head>")
		if !ok || strings.Count(head, "<title>") != 1 || strings.Count(head, `name="description"`) != 1 || strings.Contains(head, "@@") {
			t.Fatal("missing or duplicate page metadata")
		}
		return head
	}
	if err := build("https://fork.test/my-recap/"); err != nil {
		t.Fatal(err)
	}
	head := readHead()
	for _, want := range []string{"GitHub Year in Review", `rel="canonical" href="https://fork.test/my-recap/"`, `property="og:image" content="https://fork.test/my-recap/social-preview.png"`} {
		if !strings.Contains(head, want) {
			t.Errorf("missing %s", want)
		}
	}
	_, after, _ := strings.Cut(head, `<script type="application/ld+json">`)
	data, _, _ := strings.Cut(after, "</script>")
	var app map[string]any
	if err := json.Unmarshal([]byte(data), &app); err != nil || app["@type"] != "WebApplication" ||
		app["url"] != "https://fork.test/my-recap/" || app["isAccessibleForFree"] != true {
		t.Fatal("invalid hosted metadata", app, err)
	}
	if err := build(""); err != nil {
		t.Fatal(err)
	}
	if head = readHead(); strings.Contains(head, "canonical") || strings.Contains(head, "ld+json") {
		t.Fatal("unhosted demo declared a canonical site")
	}
	if _, err := renderDeck(demo(2026), out, nil, false); err != nil {
		t.Fatal(err)
	}
	if head = readHead(); strings.Contains(head, "canonical") || strings.Contains(head, "ld+json") || strings.Contains(head, "og:image") {
		t.Fatal("offline deck contains hosted metadata")
	}
}

func TestPrivateEntry(t *testing.T) {
	out := filepath.Join(t.TempDir(), "page.html")
	runWith := func(url string) error {
		return run([]string{"web-demo", "--output", out, "--private-url", url}, strings.NewReader(""), os.Stdout)
	}
	for _, bad := range []string{"http://private.test/", "https://secret@private.test", "https://private.test/?token=test", "javascript:alert()"} {
		if err := runWith(bad); err == nil {
			t.Fatal("unexpected private destination")
		}
	}
	if err := runWith("https://private.test/"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(out)
	if err != nil || !strings.Contains(string(data), `href="https://private.test/" rel="noreferrer"`) ||
		!strings.Contains(string(data), "Public GitHub username") || strings.Contains(string(data), "@@PRIVATE_LINK@@") {
		t.Fatal("missing private recap choice")
	}
}

func TestAutomaticStoryDoesNotReplayIndividualTotals(t *testing.T) {
	s := summary{Cards: []card{
		{ID: "cover", Layout: "cover"},
		{ID: "totals", Layout: "bars", Items: []pair{{"Commits", 8}}},
		{ID: "commits", Layout: "metric", Value: 8},
		{ID: "reviews_received", Layout: "metric", Value: 8},
		{ID: "monthly", Layout: "hist", Bins: []float64{8}},
		{ID: "peak_month", Layout: "metric", Value: "Jan"},
		{ID: "quiz", Layout: "quiz", Options: []any{1, 2}, Answer: intPointer(0)},
		{ID: "repo_range", Layout: "metric", Value: 1},
	}}
	cards, err := choose(s, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(cards) != 5 || len(additionalCards(s, cards)) != 0 {
		t.Fatalf("unexpected story: %v", cards)
	}
	all, err := choose(s, nil, true)
	if err != nil || len(all) != len(s.Cards) {
		t.Fatal("full catalog must remain available", err)
	}
}
