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
belong to an older PR. For timing and quizzes, GitHub returns openings in
pages of 100. After fetching each group's annual totals, the Worker follows
cursors across groups in turn, up to 1,000 openings per group and 24 extra
pages overall. It starts additional pages for up to 12 seconds. A repeated
PR ID counts once. The timing summary shows the number of openings used
against the annual total, including when search stops early.
The beta supports up to 100 repositories, ten active installations and 24
search groups. An oversized selection or permission error stops collection.
GitHub search indexing and organization policy can limit coverage.

### Recovery

Each collection permits up to two read retries. A partial commit page, short
PR page or transient failure can trigger one repeat of the same scoped read.
Retries count against the relevant paging limits. The Worker stops using a
quota when GitHub signals throttling or exhaustion. It never retries the code
exchange or stores credentials for a later refresh. When coverage is partial,
the sign-in link opens a new tab with optional reads unchecked.

### Optional commit history

Standard sign-in requests PR counts, timestamps, PR IDs and repository IDs.
Installation APIs return repository metadata including names.
**Check for AI credits** is
unchecked for every sign-in. The Worker binds the choice to the current
authorization flow. A link or callback parameter cannot enable it.

With consent the Worker checks the returned PR descriptions for blank text
and explicit AI credits. PRs always stay within the selected repositories.
The separate commit check combines three sources in this order:

- Indexed public default branches, including work outside the installation.
- Indexed nonpublic default branches in the installation, grouped by repository.
- Additional commits and merges on the selected PRs. Each batch checks up
  to 50 PRs and the first 20 commits per PR alongside the description.
  For up to 20 incomplete lists the Worker also requests the first 100
  commits using the PR endpoint. A full page is conservatively flagged.

Each commit needs a matching GitHub author ID, in-year author timestamp
and valid SHA. The first source in the list wins duplicate SHAs, independent
of request order. Squashed and rebased commits can have separate SHAs.
These counts measure distinct messages checked by commit ID, not changes
shipped, total contributions or the amount of code written with AI.

GitHub groups commit history and file access under **Contents**. We request
read-only Contents to read private commit records with the visitor’s opt-in.
The permission technically allows file access. The Worker requests no files,
patches, diffs, blobs, trees or archives. Commit queries use
[commit search](https://docs.github.com/en/rest/search/search#search-commits),
[PR commit lists](https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request)
and fixed GraphQL selections for commit ID, author identity, author date,
parent count and message. GitHub REST responses can include other metadata.
Only the fields needed for the recap are used. Existing installations can keep
using PR-only access while approval is pending. Granting the installation
permission does not turn on optional reads for any sign-in.

GitHub can omit inaccessible private
activity. We cap search at 24 pages of 100 results across all groups and ten
pages per group. Optional reads run concurrently for up to 24 seconds
before the Worker stops scheduling new requests. Coverage reports search,
PR lists and descriptions separately. If private PRs have commits and no
selected search matches, the recap marks the private index unverified.
An empty result alone cannot distinguish indexing from permissions.
The default branch sample cannot represent a complete all-branch history.

## Data handling

- The OAuth browser flow uses S256 PKCE and a ten-minute secure HTTP-only
  verifier cookie. A same-origin POST exchanges the temporary code.
  A separate same-origin POST starts an opted-in flow. The cookie holds
  a random verifier, never GitHub activity or a saved preference.
- The app client secret stays in Worker secrets. Visitor tokens and repository
  data exist only during the request. The Worker discards the refresh token
  and requests revocation of the user token in a finally block. A failed
  revocation shows a warning. Disconnect the app from
  [GitHub authorizations](https://github.com/settings/apps/authorizations)
  if necessary. An interrupted request can leave a token valid until expiry.
- Text is processed in request memory. The Worker reduces it to numbers
  using the shared credit rules. Raw descriptions, messages and repository
  identifiers stay out of the response, including error responses.
- Only the deck and summary counts go to the browser. No visitor database,
  request logging, analytics, public link, third-party assets or AI service.
  GitHub and Cloudflare operate their own infrastructure and security systems.
  **View as text** and **Copy as Markdown** use the same masked cards as
  PNG exports. Check the preview before copying. Anyone you send the text
  or image to can see counts and timing, even when names are hidden.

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
Pull requests and Contents, expiring user tokens, callback URL ORIGIN/callback, setup
URL ORIGIN/installed, no webhook or events, and no OAuth during installation.
Set each binding via `npx wrangler secret put NAME`. Never place the secret in
the public build. Pass `--private-url https://YOUR-WORKER/` to the Go
web-demo command only after verifying the live app configuration.
