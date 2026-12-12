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

Node and Playwright are for browser verification. The tagged release workflow
builds per-platform bundles with a pinned toolchain and generates provenance attestations and checksums. Pass a second output directory to
the browser test to export the synthetic README frames.

## Publish the static recap

The hosted build adds `--private-url https://year-end-diff-private.imagineer21.workers.dev/`.
This flag only adds a link. Follow the [Worker guide](apps/private-recap/README.md)
to host the opt-in private flow separately.


Build the public page from the source checkout.

```sh
go -C skills/year-in-diff run . web-demo --output ../../dist/index.html --ko-fi nimbleengineer21
node scripts/build-share-previews.mjs dist
```

GitHub Pages serves the root of the `gh-pages` branch. Update that branch with
the generated `index.html`, `share/` and `social-preview.png`. Keep `.nojekyll` and preserve
the `CNAME` file GitHub creates when a custom domain is configured. Use the
synthetic build for this branch and keep personal deck exports local.

Slack and Discord read the preview title and image from the page's HTML head.
The optional Playwright build creates static artwork by story and enables
matching links after generation. The root page keeps its generic image.
No usernames or personal data go into the generated pages. Readers are
redirected to the player with their share query intact.

`--ko-fi` adds a plain link below the final public recap card. For a fork,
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

Use [the LinkedIn launch link](https://nimbleengineer21.github.io/year-in-diff/?utm_source=linkedin)
and filter by `source = linkedin`. Only that exact tag is recognized. The tag
applies throughout the page visit and is removed from generated share links.

| Question | Events and filters |
| --- | --- |
| Where do creators drop off? | Start with `recap landing viewed`. Follow `recap requested`, `recap ready` and `recap card viewed` with `card = public`. Filter the last three steps to `entry = created`. The Share card shortcut can skip earlier cards. |
| How far did they get? | `recap card viewed` counts each distinct card once per recap. Combine it with `recap card revisited` for the last observed `card`, `position`, `total_cards` and distinct `cards_seen` in timestamp order. `recap replay clicked` counts restarts via the replay button. |
| What failed to load? | Break down `recap failed` by `reason`, including `rate_limit`, `not_found`, `network` and `timeout`. Partial results count as `recap ready` with `partial = true`. |
| Did people share? | Compare `share link clicked` with `share link result` by `outcome`. The browser reports native handoff, clipboard copy, cancellation or a manual copy prompt. Social links report `outcome = social` and a fixed `network` name. These clicks do not confirm publication. Break down `png download clicked` and `png copy clicked` by card. |
| Did recipients finish their own recap? | Follow `recap ready` and `make yours clicked` with `entry = shared`, then `recap card viewed` with `entry = created` and `card = public` in the same visit. |
| Which optional features get used? | Compare `review duet requested` with `review duet result` by `trigger` and `outcome`. Break down `browser curation` by `outcome` and compare playback and sharing by `curation` (`browser` or `standard`). |
| Where do people go next? | `support clicked` counts Ko-fi clicks. `project link clicked` counts GitHub project clicks. Donations and installations remain private. |

[PostHog IP data settings](https://posthog.com/docs/privacy/data-storage#discarding-ip-addresses-at-project-level) ·
[PostHog funnels](https://posthog.com/docs/product-analytics/funnels)

### Host the Copilot beta on Render

Deploy the [Render Blueprint](render.yaml) from the branch containing the beta.
It uses one Free Docker web service. Use a Render workspace without a payment
method to keep bandwidth and build overages from incurring charges.

1. Register a dedicated GitHub OAuth app. Use the Render service’s HTTPS
   origin as the homepage and `<origin>/auth/callback` as the authorization
   callback. Use the exact callback URL and enable expiring user access tokens.
2. Set `YID_GITHUB_CLIENT_ID` and `YID_GITHUB_CLIENT_SECRET` in Render's
   environment settings. If the Blueprint prompts for them before assigning
   a hostname, use the planned hostname and verify it before testing sign-in.
3. Open `<origin>/health` and confirm `signIn` is `true`. Test with a GitHub
   account that has Copilot access. Generate a recap, download a card, and
   verify the share link opens the public deck without signing in.
4. Add `--copilot-url https://YOUR-SERVICE.onrender.com/auth/github` to the
   public build command. Keep the Ko-fi and PostHog flags when rebuilding
   GitHub Pages.

The beta stores the visitor's OAuth token in server memory for one curation
request or up to 15 minutes. Only the account login is returned to the browser.
The browser reads public activity anonymously and submits enumerated card IDs
and numeric facts for the Copilot prompt. The SDK uses the visitor's token and
an empty tool allowlist. Reports link back to the public deck. The signed-in
beta runs without the public analytics tracker.

For local verification, use `npm ci --prefix apps/copilot-beta`, then run
`npm test --prefix apps/copilot-beta`. Build the hosted page with the regular
`web-demo` command, adding `--copilot-beta-public-url` with the public site URL.
Set `RECAP_ASSET_DIR` to the absolute directory containing the resulting
`index.html` and `social-preview.png`, then run `npm start --prefix apps/copilot-beta`.
For live local OAuth, configure a separate GitHub app with the callback at
`http://127.0.0.1:8080/auth/callback` and supply its credentials by environment.

[Render free limits](https://render.com/docs/free) ·
[GitHub Copilot OAuth setup](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth)

### Connect yearenddiff.com after registration

1. In your GitHub account's **Settings → Pages**, add `yearenddiff.com` and
   verify ownership using the TXT record GitHub gives you.
2. In **Repository Settings → Pages**, save `yearenddiff.com` as the custom domain.
3. At your DNS provider, set four apex `A` records for `@`, one per GitHub Pages
   address. Use `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, and
   `185.199.111.153`. If you also want a `www` address, add a `CNAME` from
   `www` to `nimbleengineer21.github.io`. Use **DNS only** for these records in
   Cloudflare.
4. Turn on **Enforce HTTPS** when GitHub makes it available. Open both the home
   page and a shared card on the new domain.

[GitHub Pages custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
