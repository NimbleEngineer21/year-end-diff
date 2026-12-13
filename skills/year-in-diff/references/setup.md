# Source setup

Use the executable for your platform and the providers’ read permissions. Demo mode works offline.

| Provider | Credentials and scope |
| --- | --- |
| GitHub code | A signed-in `gh` for github.com or `GITHUB_TOKEN`. Grant access to the repositories you want covered. Commits come from default branches of repositories visible in the contribution index. GitHub's PR search determines visible PRs and review candidates. |
| GitHub Issues | Same credential. Use `--sources github,github-issues` for code and issues together. With automatic source detection, set `YID_GITHUB_ISSUES=1`. Counts visible authored or currently assigned issues. |
| Jira Cloud | `JIRA_API_TOKEN`, `YID_JIRA_EMAIL`, and `YID_JIRA_SITE` such as `https://team.atlassian.net`. For a scoped token, set `YID_JIRA_CLOUD_ID` instead of the site. Counts visible reported or currently assigned issues. |
| Linear | `LINEAR_API_KEY` from your own account. Counts visible issues you created or are currently assigned. |
| Confluence Cloud | `CONFLUENCE_API_TOKEN`, `YID_CONFLUENCE_EMAIL`, and `YID_CONFLUENCE_SITE`. For a scoped token, set `YID_CONFLUENCE_CLOUD_ID` instead of the site. Counts pages created by the viewer or with the viewer as the latest editor. |
| Notion | `NOTION_TOKEN` from a connection with read access to the pages you want covered, or a personal access token. Workspace-owned connections also require `YID_NOTION_USER_ID` set to your own human user ID. Counts created or most-recently-edited pages visible to the token. |

Create a token in the provider UI. Copy it and run, for example,
`year-in-diff login linear`. The command checks the token shape, makes one
identity API call, writes the validated token, then clears it from the clipboard
if it is still there. On Linux, clipboard login uses wl-clipboard, xclip, or
xsel when available. Environment credentials also work on headless machines
and can use token formats outside the clipboard detector's patterns.

GitHub reads `gh auth token` first, then `GITHUB_TOKEN`. Other providers start
with their environment variable. The next fallback is macOS Keychain, Linux
Secret Service (`secret-tool`), or Windows Credential Manager. The last fallback
is `~/.year-wrapped/credentials.json` with owner-only permissions (0600 on POSIX,
an account-only ACL on Windows).

## Modes and local files

- **Full** connects GitHub code and at least one tracker or docs source.
- **Code-only** connects GitHub code.
- **Tracker-only** connects tracker or docs sources. This includes docs-only use.
- **Demo** uses synthetic data. The demo writes its summary beside the deck.

A live run puts `summary.json` and the GitHub response cache under
`~/.year-wrapped/<year>/`. The command prints the precise paths and a deletion
command. `--no-cache` skips raw-response persistence. The deck and ASCII exports
go to the working directory or `--output-dir`. Delete those exports separately
if desired. The share card uses aggregate counts. Review a personal summary
before pasting it into a chatbot and review any PNG before posting it.

Live dates use the operating system's time zone by default, including daylight
saving changes. Pass an IANA timezone with `--timezone`. The executable includes the timezone database. `--chronotype` adds a private
local-hour histogram. `--labels` includes repository, project, owner and
agent names in the local summary and deck, plus owner names in the terminal.
Exports contain no credentials. Each tracker or docs adapter connects to
one configured account, site or workspace per run.

### GitHub owners and agents

The GitHub source includes visible activity attributed to the signed-in
account across personal and organization repositories. The coverage line
counts owners with PRs opened, reviews given or commits authored in the
selected year. An owner can be a person or an organization. The deck groups
overflow after six owners when there are more than seven. See `stats.owners`
in the local summary for all rows.

- `--org studio,lab` and `--org studio --org lab` request the same private
  percentiles. They leave the activity scope unchanged. Each comparison uses
  visible members who opened PRs in that organization. Membership and peer
  counts stay in memory. A missing percentile means the viewer was absent
  from the visible active population. The first requested org is Owner A.
- `--agents 'helper[bot],worker'` adds separate counts for the exact logins
  you list, in order starting with Agent A. Use dedicated accounts you
  operate. Search spans all activity visible to your GitHub credential,
  including unrelated work if you name a shared app. The CLI cannot verify
  ownership or identify who prompted an app. Omit this option to skip agent
  searches. A human review of a bot PR counts either way.
- Agent PRs and GitHub Issues count items opened during the reporting year.
  Add `--sources github,github-issues` for authored issues. Your normal
  Issues scope still includes assignments. Agent commits use
  [GitHub commit search](https://docs.github.com/en/search-github/searching-on-github/searching-commits)
  and count unique SHAs on indexed default branches with a matching author.
  Unlinked commits and work outside that search can be missing.
- The deck lists up to seven individual agents and seven percentiles.
  `stats.agents` and `stats.percentiles` retain every entry under its display
  label. Extra queries use your existing GitHub credential and can hit rate
  limits. They bypass the raw response cache. Use `--no-cache` to skip the
  regular viewer cache too.

### GitHub collection and caching

Viewer search uses weekly windows and four workers. An open result expires
within 12 hours and is refreshed when its window closes. A closed window
stays fresh until 14 days after close. Historical windows first fetched after
that interval get a 14-day refresh cycle. The Go collector uses new cache
keys. If you want to remove old Python cache entries, delete that year's
`cache/` folder after collection finishes. This leaves the saved summary intact.

The collector respects provider retry and rate-limit reset times within its
time budget. Provider size, throttling, token visibility, and indexing can
limit coverage. A Confluence page with missing creator information counts
when its recorded latest editor is the viewer.

## Repository history

GitHub's creation contributions identify repositories created by the viewer.
Dated archives cover non-fork repositories the viewer currently owns. A quiet
repository is a personal repository that had visible work from the viewer
last year and has none this year. Repositories already archived by the end
of the recap are excluded from the quiet count. That count requires a
complete archive lookup. Current-year recaps reflect year-to-date activity.

Outside-repository cards count the viewer's opened PRs, submitted reviews,
and authored commits outside their personal namespace, including work in
organizations they own. The licensed-public subset uses GitHub's detected
license and public visibility. The organization card requires prior-year
organization activity and compares stable organization IDs across two years.
It covers the fetched PRs, reviews, and authored default-branch commits.
It does not report membership or activity outside those records.

Review paths count the viewer's PRs opened in the reporting year and review
records submitted before the end of that year. The direct-push card counts
only activity GitHub returned for the viewer on the current default branch of
repositories discovered from their work. Repository permissions, API coverage,
and the live run's time budget can limit the count.

## Work accounts

For a separate GitHub.com account, use a current GitHub CLI authorized
through your enterprise SSO. With `--github-user WORK_LOGIN`, both
`preflight` and `live` verify your identity online using the selected
GitHub CLI account. The skill never switches accounts or falls back to
another token in this mode. Access still depends on enterprise policies.
The default source is GitHub code. You can include GitHub Issues with
`--sources github,github-issues`. Raw caching is disabled and the summary,
HTML and text default to a separate folder under
`~/.year-wrapped/accounts/`. Keep these files on your approved machine.
This flag accepts your work login, including an enterprise suffix.
`--org` selects a percentile comparison and cannot select a login.
