# Maintenance and forks

NimbleEngineer21 maintains the official repository. The MIT license permits
forks and independent changes.

When updating a GitHub Action, resolve its release tag to a full commit SHA
in the action's official repository. Update the SHA and version comment
together wherever CI and the release workflow use that action.

## Add an adapter

1. Resolve the authenticated viewer and keep provider-specific filtering and
   pagination in the adapter. Reuse the HTTPS client in `client.go`. Keep
   tokens and provider response bodies out of errors.
2. Normalize activity into a `row` in `model.go`. Use a stable provider ID,
   an actor, and a UTC instant for each PR, review, commit, ticket, or page.
   A review needs its PR author's identity as `Target`. Use `Done` for merge
   and close instants and `Revision` for competing copies.
3. Return the viewer identity and rows. Register the provider in `live.go`,
   add its credential and identity probe, and document its scope. Add future GitLab or Bitbucket
   collectors as provider-specific functions that return the same normalized
   result as GitHub.
4. Add sanitized normalization and pagination fixtures. Verify only
   the viewer's statistics reach the summary.

## Verify changes

```sh
go -C skills/year-in-diff test ./...
go -C skills/year-in-diff build -o ../../year-in-diff .
YID_FIXTURE_DIR="$PWD/output/decks" go -C skills/year-in-diff test -count=1 -run TestBrowserFixtures
npm install --no-save --package-lock=false playwright@1.58.2
npx playwright install chromium
node tests/browser.mjs output/decks
node tests/review-duet.mjs output/decks/site.html
node apps/private-recap/build.mjs
node --test tests/*.test.mjs
```

The responsive tests exercise phone, tablet and desktop layouts with
synthetic public, private and local decks. To repeat them in WebKit after
building the fixtures and the private page, run `npx playwright install webkit`
and `YID_WEBKIT=1 node --test tests/responsive.test.mjs`.

After installing Playwright and Chromium, run `bash scripts/check-coverage.sh`
from the repository root on Linux or macOS. Linux CI runs the same checks.
Each of the following must reach 85% across its suite.

- Go statement coverage with the race detector
- Node line, branch and function coverage for the two Workers, including
  the bundled private story code. Build and app registration tools are excluded.
- Chromium line coverage for the shared deck script, public assets and private
  client. The report combines V8 ranges across fresh test pages. A line counts
  when its first non-space character ran. Blank lines, line comments and
  punctuation-only lines are skipped. This measures source lines, not branches
  or a percentage of possible user journeys.

The Go profile and browser line numbers are under `output/coverage/`.
The browser tests use fixture responses and simulated permissions. They don't
require a GitHub account or real clipboard, AI model or analytics service.

Node and Playwright are for browser verification. The tagged release workflow
builds per-platform bundles with a pinned toolchain and generates provenance attestations and checksums. Pass a second output directory to
the browser test to export the synthetic README frames.

## Publish the static recap

Set `--public-url` to the canonical HTTPS directory URL of your hosted player.
The player uses this address for its canonical link, WebApplication metadata
and social preview images. Omit it when building an unhosted demo. Use the
same address on mirrors, even when their hostnames differ.

The hosted build also adds `--private-url https://private.yearenddiff.dev/`.
This flag only adds a link. Follow the [Worker guide](apps/private-recap/README.md)
to host the opt-in private flow separately.


Build the public page from the source checkout.

```sh
go -C skills/year-in-diff run . web-demo --output ../../dist/index.html --ko-fi nimbleengineer21
node scripts/build-share-previews.mjs dist
```

GitHub Pages serves the root of the `gh-pages` branch. Update that branch with
the generated `index.html`, `share/` and `social-preview.png`. For a build
with `--public-url`, include `github-statistics/` and `favicon.svg` too. Keep `.nojekyll` and preserve
the `CNAME` file GitHub creates when a custom domain is configured. Use the
synthetic build for this branch and keep personal deck exports local.

Slack and Discord read the preview title and image from the page's HTML head.
The optional Playwright build creates static artwork by story and enables
matching links after generation. The root page keeps its generic image.
No usernames or personal data go into the generated pages. Readers are
redirected to the player with their share query intact.

`--ko-fi` shows a small link below the finale after the viewer has seen the
opening card. Shared previews start at the finale with the link hidden. For a fork,
replace the username with the one in your public Ko-fi URL or omit the flag.

### Anonymous PostHog analytics

Use the PostHog Cloud Free plan. Under **Project Settings**, enable **Discard
client IP data** and keep **Session replay** off. Build with the public `phc_`
project token and the project's `us` or `eu` region.

```sh
go -C skills/year-in-diff run . web-demo --output ../../dist/index.html \
  --ko-fi nimbleengineer21 --posthog-token "$POSTHOG_PROJECT_TOKEN" --posthog-region us
```

Analytics run only on HTTPS public builds with a project token. The app honors
Global Privacy Control and Do Not Track. A random ID connects events until the
page reloads. Counts represent visits and actions. The app excludes GitHub
usernames, repositories, card text, AI prompts and output, raw errors, URLs,
referrers, session recordings and person profiles from PostHog.

Use [the LinkedIn launch link](https://yearenddiff.dev/?utm_source=linkedin)
and filter by `source = linkedin`. Only that exact tag is recognized. The tag
applies throughout the page visit and is removed from generated share links.

| Question | Events and filters |
| --- | --- |
| Where do creators drop off? | Start with `recap landing viewed`. Follow `recap requested`, `recap ready` and `recap card viewed` with `card = public`. Filter the last three steps to `entry = created`. The Summary shortcut can skip earlier cards. |
| How far did they get? | `recap card viewed` counts each distinct card once per recap. Combine it with `recap card revisited` for the last observed `card`, `position`, `total_cards` and distinct `cards_seen` in timestamp order. `recap replay clicked` counts restarts via the replay button. |
| What failed to load? | Break down `recap failed` by `reason`, including `rate_limit`, `not_found`, `network` and `timeout`. Partial results count as `recap ready` with `partial = true`. |
| Did people share? | Start with `share sheet opened`, then compare `share link clicked` with `share link result` by `outcome`. The browser reports native handoff, clipboard copy, cancellation or a manual copy prompt. Social links report `outcome = social` and a fixed `network` name. These clicks do not confirm publication. Break down `png download clicked` and `png copy clicked` by card. |
| Did recipients finish their own recap? | Follow `recap ready` and `make yours clicked` with `entry = shared`, then `recap card viewed` with `entry = created` and `card = public` in the same visit. |
| Which optional features get used? | Compare `review duet requested` with `review duet result` by `trigger` and `outcome`. Break down `browser curation` by `outcome` and compare playback and sharing by `curation` (`browser` or `standard`). |
| Where do people go next? | `support clicked` counts Ko-fi clicks. `project link clicked` counts GitHub project clicks. Donations and installations remain private. |

[PostHog IP data settings](https://posthog.com/docs/privacy/data-storage#discarding-ip-addresses-at-project-level) ·
[PostHog funnels](https://posthog.com/docs/product-analytics/funnels)

### Publish both .dev domains

The public Worker deploys the same release directory as GitHub Pages. Keep
`dist/` limited to the built index, SVG icon, social preview and generated
`github-statistics/` and `share/` trees. Never put personal exports there. Build from the repository root with
a public PostHog project token or omit both analytics flags.

```sh
go -C skills/year-in-diff run . web-demo --year 2026 --output ../../dist/index.html \
  --public-url https://yearenddiff.dev/ \
  --private-url https://private.yearenddiff.dev/ --ko-fi nimbleengineer21 \
  --posthog-token "$POSTHOG_PROJECT_TOKEN" --posthog-region us
node scripts/build-share-previews.mjs dist
(cd apps/links && npx wrangler deploy)
```

- `yearenddiff.dev` serves the public player. The GitHub Pages mirror lives at
  [the renamed project URL](https://nimbleengineer21.github.io/year-end-diff/).
  The Worker lists the homepage and statistics guide in `/sitemap.xml`
  and advertises the sitemap in `/robots.txt`. Recap links with a username request `noindex`
  via HTTP on the Worker and via JavaScript on static mirrors. This asks
  search engines to exclude the link. Anyone can still open a public recap.
- The `mydiff.dev` root and `www` homepages permanently redirect to
  `https://yearenddiff.dev/`. Preserve the query on homepage redirects.
  See the [search visibility audit](docs/search-visibility.md).
- `mydiff.dev/LOGIN` shows a lookup prompt. Adding `/YEAR` opens the player
  immediately. Optional story artwork, duet and highlight IDs travel with
  the shared link. These are unsigned public lookups. They do not establish
  that the GitHub account owner used the product. No server-side GitHub
  lookup, per-person record or private activity is used for the short links.
- `private.yearenddiff.dev` runs the separate Worker. Keep both
  `/callback` addresses registered on GitHub while supporting the old
  workers.dev URL. Never redirect a sign-in code or verifier between hosts.

Check an old Pages link, a bare username, a complete short link and
**Make yours** after every deployment. Check that a LinkedIn preview sees
a 1200 × 630 PNG and the sharing query preserves the year and card IDs.
