# Private PR beta

The public site links to an isolated Worker origin. GitHub handles the app
installation, account selection and any organization SSO or approval. Choose
**Only select repositories** during installation. Existing users can sign
in again without reinstalling. For multiple organizations on one GitHub
identity, install once per account and then sign in once. The recap combines
accessible installations and counts each repository ID once. The limits
below apply to the combined selection. An inaccessible installation can
prevent a complete result. Check each account’s approvals and SSO if this
happens. No organization names or error responses from GitHub are shown. Check GitHub's [installation settings](https://github.com/settings/installations)
to review, change or remove access. Installing an app persists at GitHub.
Clearing a deck or revoking the user token does not uninstall the app.

## What gets counted

The Worker counts PRs opened and merged during 2026 UTC using two independent
searches for the signed-in author. It restricts searches to accessible repositories
from this GitHub App's active installations, including public ones. A merge can
belong to an older PR. Timelines and quizzes use up to the latest 100 openings.
The beta supports up to 100 repositories, ten active installations and 24
search groups. An oversized selection or permission error stops collection.
GitHub search indexing and organization policy can limit coverage.

Only read-only PRs and mandatory metadata are needed. GitHub's PR permission
also allows reading diffs. The recap asks GraphQL for counts, timestamps and
repository IDs. It does not request source files, patches, titles or PR bodies.
The installation APIs return repository metadata including names. This web
flow skips commit collection, AI attribution, AI remixing and public share links.

## Data handling

- The OAuth browser flow uses S256 PKCE and a ten-minute secure HTTP-only
  verifier cookie. A same-origin POST exchanges the temporary code.
- The app client secret stays in Worker secrets. Visitor tokens and repository
  data exist only during the request. The Worker discards the refresh token
  and requests revocation of the user token in a finally block. A failed
  revocation shows a warning. Disconnect the app from
  [GitHub authorizations](https://github.com/settings/apps/authorizations)
  if necessary. An interrupted request can leave a token valid until expiry.
- Only the deck and summary counts go to the browser. No visitor database,
  request logging, analytics, public link, third-party assets or AI service.
  GitHub and Cloudflare operate their own infrastructure and security systems.
  Keep exported images private if even aggregate activity is sensitive.

## Build and test

From the repository root with Node 24 and Playwright installed, run:

```sh
node apps/private-recap/build.mjs
node --test tests/private-recap.test.mjs
```

The build assembles the shared card renderer and narrative rules without
public network scripts. Browser tests use fictional repositories and users.

## Deployment

Set the Worker name and HTTPS ORIGIN in wrangler.jsonc. Use an isolated
workers.dev origin with no other apps, log drains, analytics or tracing.
Build and deploy with Wrangler 4 from this directory. The Worker refuses
requests without CLIENT_ID, CLIENT_SECRET and APP_SLUG.

The maintainer can run `node register.mjs` with a local signed-in browser
and Wrangler available through npx. The loopback helper is configured for
the upstream owner and deployment. Forks should update the owner and URLs
first. It uses the GitHub App manifest flow and pipes the app secret and
public IDs to Wrangler over stdin. It discards the unused signing key and
webhook secret. Registration is separate from installation.

For a manual registration, configure a public GitHub App with read-only
Pull requests, expiring user tokens, callback URL ORIGIN/callback, setup
URL ORIGIN/installed, no webhook or events, and no OAuth during installation.
Set each binding via `npx wrangler secret put NAME`. Never place the secret in
the public build. Pass `--private-url https://YOUR-WORKER/` to the Go
web-demo command only after verifying the live app configuration.
