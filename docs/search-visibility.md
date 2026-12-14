# Search visibility audit · December 14, 2026

## Baseline

Google Search Console verified both domain properties through Cloudflare DNS.
Keep the verification TXT records in both zones. The [sitemap report](https://search.google.com/search-console/sitemaps?resource_id=sc-domain%3Ayearenddiff.dev)
accepted the original one-page sitemap. URL Inspection reported both roots
unknown to Google. The primary homepage passed Google's live smartphone test,
including crawling and indexing permission. New property reports were still
processing, so there is no reliable clicks, rankings or Core Web Vitals
baseline yet. A successful fetch alone does not establish indexing.

## Search intent and landing pages

| Search | Destination | What visitors can do |
| --- | --- | --- |
| GitHub Wrapped, GitHub year in review | [Homepage](https://yearenddiff.dev/) | Enter a username, see public activity for free and share a story. |
| Developer year in review | [Homepage](https://yearenddiff.dev/) and [local instructions](../README.md#run-locally) | Choose public, private or local collection. |
| GitHub statistics, GitHub contribution summary | [Statistics guide](https://yearenddiff.dev/github-statistics/) | Reconcile opened and merged counts, graph differences, sampling and AI attribution. |

A spot check surfaced annual recap tools including [GitShine](https://www.gitshine.com/wrapped)
and [10015](https://10015.io/tools/github-wrapped). Distinguish this project
with explainable coverage, the free public path and local operation. Keep one
evergreen guide with concrete examples and [GitHub's counting rules](https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference).
Avoid yearly copies and public profile directories. Link directly to the guide
from the player and repository. Its answers and navigation work without scripts.

## Routing and privacy

| Surface | Before | Release policy |
| --- | --- | --- |
| Primary root | 200 with canonical, separate 200 index.html | One canonical root. Redirect index.html permanently. |
| Short root and www aliases | 302, sometimes two hops | One 308 to the canonical homepage, preserving query parameters. |
| Short handles and dated stories | Prompt or player with noindex | Retain both. Blanket redirects lose the prompt, story preview or player state. |
| Personalized player, share pages | noindex for usernames, duets and stories | Include cut parameters too. Keep these URLs crawlable so robots can see noindex. |
| Pages mirror | Canonical homepage, client-side noindex for recaps | Same canonical targets as the Worker, including the new guide. Static hosting cannot set per-query HTTP headers. |
| Private service | Separate origin, noindex and nofollow | Excluded from the release and sitemap. Keep authentication independent. |

Google treats [permanent redirects](https://developers.google.com/search/docs/crawling-indexing/301-redirects)
as a strong canonicalization signal. Only the primary site has indexable
documents. Submit its sitemap once per change, with no queries, handles,
preview shells, redirects or private pages. Noindex is advisory. Anyone with a
public username can still generate a recap.

## Previews, structured data and AI discovery

- The homepage previously had an app description but no site entity. Its JSON-LD
  now connects the free WebApplication to a [WebSite](https://developers.google.com/search/docs/appearance/site-names).
  The WebPage guide references the same identifiers. No invented ratings or
  promises of [software rich results](https://developers.google.com/search/docs/appearance/structured-data/software-app).
- The primary favicon was inline only. The hosted bundle now exposes a stable
  SVG. Static HTML includes descriptive titles and large-card metadata with
  absolute PNGs for the homepage, guide and 21 stories. A fixed Open Graph URL
  on the player could erase share parameters, so only the guide sets it.
- The primary robots file advertises the sitemap. The short host showed
  Cloudflare content-signal comments. No changes to training policy, security
  controls, analytics or logging are needed. Initial user-agent requests for
  Googlebot, OAI-SearchBot, Claude-SearchBot, LinkedInBot and Twitterbot got
  HTTP 200 at the homepage. These tests cannot verify crawler IP access or
  guarantee a search result or citation.
- Check [OpenAI's search crawler](https://platform.openai.com/docs/bots)
  separately from GPTBot and [Claude-SearchBot](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
  separately from ClaudeBot. [Google AI search features](https://developers.google.com/search/docs/appearance/ai-features)
  require indexed, snippet-eligible pages. Keep answers visible in HTML and
  investigate verified crawler blocks in Cloudflare if real fetches fail.

## Release checks

Follow [the public deployment procedure](../CONTRIBUTING.md#publish-both-dev-domains).
Run the coverage suite, check the production bundle in local Worker development
and verify CI before merging. Deploy only the public Worker and mirror the same
files to Pages. Confirm the two sitemap URLs return 200, match their canonical
links and expose PNGs. Recheck the short prompt, dated link and Make yours.
If needed restore the previous Worker version and revert the Pages publication
together. Browsers may retain permanent redirects.

Resubmit the sitemap after publication and inspect both canonical pages.
Recheck Google's selected canonical, indexing status and any crawl errors after
processing. Compare impressions, clicks, click-through rate and position by
page and query group over the first 28 days with the next 28 days, allowing for
year-end seasonality. Use existing anonymous completion and sharing metrics
separately. Avoid collecting usernames or raw recap URLs for attribution.
