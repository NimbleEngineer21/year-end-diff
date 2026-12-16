# Year-End Diff

**[yearenddiff.dev](https://yearenddiff.dev/)** · Your engineering year, one card at a time.

Turn a year of pull requests, reviews, tickets, and docs into a personal deck.
Play it in your browser, revisit it in your terminal, or share a portrait PNG.

[![CI](https://github.com/NimbleEngineer21/year-end-diff/actions/workflows/ci.yml/badge.svg)](https://github.com/NimbleEngineer21/year-end-diff/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-5942d2)](LICENSE)
[![Go](https://img.shields.io/badge/built%20with-Go-00ADD8)](#run-locally)

[Play a public recap](https://yearenddiff.dev/) · [Run locally](#run-locally) · [Install the skill](#install-the-skill) · [Use any chat app](#use-any-chat-app)

**On your computer**, use the open-source `year-in-diff` tool with or without
an agent. The demo, ASCII playback and rendering work offline. Local decks
have no analytics. Live collection uses your chosen providers and permissions.

## Play your public recap

[Open Year-End Diff](https://yearenddiff.dev/) or see [how the GitHub statistics are counted](https://yearenddiff.dev/github-statistics/).
Enter a GitHub username and choose **Make my recap**. Step through the cards
with the arrows or tap the deck. Choose **Share** and **Copy link**. The link opens on the final recap when a
recipient visits, with **Replay recap** for the whole story and **Make yours**
to start their own. A bare `mydiff.dev/USERNAME` link asks before looking up
public data. A dated link opens the recap immediately. Anyone can generate
these public links, including for another profile. Slack and Discord can show a branded preview of the link.

Select **Share**, then edit the suggested caption and review the attached
link. X, Threads, Bluesky and Mastodon receive the caption and link. LinkedIn
and Facebook receive the link and the app tries to copy your caption for you
to paste. You review and publish on the destination site. Link previews use
artwork for the story on your final card when available. Choose **Export → Download PNG** to
attach your personal card instead. Each `@handle` opens that GitHub profile.

### Read or reuse a recap

Choose **View as text** to read the cards in order. Select a heading to jump
back to that card. If you're using a browser agent, ask it to open this view
and read the cards before picking highlights. The text includes quiz answers.

Choose **Copy as Markdown** to preview the current deck, then **Copy Markdown**
to put it on your clipboard. Review names, dates and counts before pasting
into a README, team update or chat. If the browser blocks clipboard access,
use your device's Copy command on the selected text.

Your activity shapes the opening card, captions and finale. A long gap between
PRs in the same repo might earn you **The Comeback Kid**. Depending on the
evidence, you may see a weekday quiz, a streak, a burst of PRs, a quick merge,
weekend or hourly activity, or the date of a recent PR. Times are UTC. The
recap reads the selected year's PR openings and commits in pages of 100,
alternating older pages while the search budget allows. The history summary
shows how many PRs informed the cards. Expand it to see how many descriptions
and commit results were checked. Annual PR totals come from GitHub's counts
even when only part of the history is available.

For a work account, choose **Include private repos** to install the GitHub
App or sign in. Your organization may require SSO or administrator approval.
You can also [run locally](#run-locally) with your own authorized GitHub CLI.
The hosted recap covers your contributions across selected repositories.

**AI in the credits** counts explicit attribution lines in sampled PR
descriptions and public commit messages attributed to the account on
default branches. It separates merge commits from other commits. Explicit statements
such as “Written with AI assistance” also count. Merely naming a tool does not. A missed or omitted
credit is possible, as is a false match. The counts say nothing about how
much code an assistant wrote. Commit search is best effort and the card
only appears when there's a match. The raw text stays out of the draft,
analytics and the model prompt.

The recap pages through the year’s [GitHub commit search](https://docs.github.com/en/rest/search/search#search-commits)
results, 100 at a time. It uses up to eight anonymous searches across PRs
and commits, leaving room for two Review Duet searches in a fresh minute.
A lower remaining quota or timeout can shorten the scan. The disclosure
shows how many results we checked. A commit found in multiple repositories
counts once toward AI credits, even though GitHub returns it in each repo.

If a page fails, the recap still uses earlier pages and available PR descriptions.
The **History** disclosure explains a timeout, a visible GitHub
denial or rate limit, partial results, or an unreadable response. A browser
can hide the HTTP status when it blocks a cross-origin response. The app
doesn't count an unavailable search as zero credits or retry it automatically.

**The Minimalist** appears when at least two PR descriptions are blank.
Empty descriptions count in the sample. A missing field stays unknown.
**AI in the credits** also shows the percentage of PR descriptions with credits
when at least two of three or more qualify. Otherwise it checks the same
threshold for commit messages separately. **The Night Shift** counts two or
more credited commits with author timestamps from midnight to 6 am UTC.

Open **More stories and remixes** and choose **Find AI-linked reviews** to check up to five matching PRs among
50 recent public search results. We check the author’s GitHub account type
and a list of known coding apps, or an explicit credit on a person's PR.
**Trust, but Verify** counts distinct PRs with your submitted review in the
selected year. **Time to first approval** shows the median
time from opening to your first recorded approval across at least three PRs.
That includes time waiting. Reviewing an app’s PR doesn't prove you ran it.
These bonus cards stay in the tab. Download a PNG to share one.

On supported devices, **Remix with local AI** lets the browser pick and order
three highlights when there are at least four eligible cards. The browser
may first offer a large model download. This is optional. The
[Prompt API](https://developer.chrome.com/docs/ai/prompt-api) receives card IDs
and numbers only. You can also choose **Pick highlights in Copilot** to review a
prompt, paste it into GitHub Copilot chat using your own account and bring
back the JSON reply. Your plan and usage limits apply. Neither flow changes
measurements. Optional captions appear in this tab and exported PNGs. The shared link
includes the selected IDs so anyone can replay the mix without a model.
If a selected card is no longer available, the link opens the full recap.

The hosted site measures anonymous visits, playback and sharing with PostHog.
It excludes usernames, repo names, URLs and session recordings. The public
share URL itself includes the GitHub handle. Local builds have analytics off
by default. See [analytics details](CONTRIBUTING.md#anonymous-posthog-analytics).

Choose **Find a review duet** to look for a teammate you exchanged public PR
reviews with. The lookup uses a bounded sample of public reviews from the
recap year. When it finds a two-way exchange, the deck adds a card and
**Copy link** includes the duet.

Build the standalone site from a checkout to run it locally.

```sh
go -C skills/year-in-diff run . web-demo --output ../../dist/index.html
```

The browser reads public pull request activity directly from GitHub. The public
page is ad-free and works without GitHub sign-in, an API key, or a model.
Public history retries an interrupted search page once, with up to two extra
attempts inside the existing request and time limits. It keeps two searches
available for Review Duet. If gaps remain, open **Partial history** and choose
**Try for better coverage** after the cooldown. A refresh that fails or
finds fewer records leaves your current recap in place.

A private retry requires a fresh sign-in and a new choice about reading
descriptions and commit messages. Your existing deck stays in its tab.

You can also open the generated file offline and choose **Start demo** to play
the synthetic deck. At the end, choose **Show me more** to open cards skipped
in the highlights, or **Replay highlights** to start over.

## Run locally

[beta-downloads]: https://github.com/NimbleEngineer21/year-end-diff/releases/tag/v0.2.0-beta.7

1. Download the platform ZIP from [v0.2.0-beta.7][beta-downloads] for the
   current recap features or from the [latest stable release](https://github.com/NimbleEngineer21/year-end-diff/releases/latest).
   Choose `darwin` for macOS, `linux` or `windows`, then `arm64` for Apple
   Silicon or ARM64, or `amd64` for Intel and AMD x64. The **Source code**
   archives require a Go build.
2. Extract the ZIP. Open a terminal in the directory containing the
   `year-in-diff` folder. If you're installing for an agent, you can
   [extract directly into its skills directory](#install-the-skill) instead.
3. Generate the synthetic demo and play it in your terminal.

**macOS or Linux**

```sh
./year-in-diff/bin/year-in-diff demo
./year-in-diff/bin/year-in-diff play year-in-diff-demo-summary.json
```

**Windows PowerShell**

```powershell
.\year-in-diff\bin\year-in-diff.exe demo
.\year-in-diff\bin\year-in-diff.exe play year-in-diff-demo-summary.json
```

Press **Enter** or **n** for next, **p** for previous, a number to answer a
quiz, or **q** to quit. Here's a card from the demo.

```text
The year in numbers
===================
Pull requests opened                   107  ######
Reviews given                           71  ####
Commits                                427  ######################
Tickets completed                       61  ###
Docs pages                              31  ##
Small changes add up fast.
```

Open `year-in-diff-demo.txt` in any text editor or `year-in-diff-demo.html`
in a browser. Use arrows or **Autoplay**, then **Download PNG** to export
a 1080 × 1350 card. **Summary** opens the aggregate recap.

<details>
<summary>Preview the synthetic deck</summary>

<img src="docs/demo.gif" alt="Portrait demo with yearly totals, reviews, a quiz and a share card" width="420">

</details>

<details>
<summary>Verify a download or build from source</summary>

Verify your platform archive with the GitHub CLI. For the current beta on
Apple Silicon, run the following command in your download directory.

```sh
gh attestation verify year-in-diff_darwin_arm64.zip --repo NimbleEngineer21/year-end-diff
```

For releases through `v0.2.0-beta.3`, including `v0.1.1`, use
`--repo NimbleEngineer21/year-in-diff` to match the original signing identity.

macOS bundles ship without Apple notarization. For a verified archive you
trust, see [Apple’s Open Anyway instructions](https://support.apple.com/en-us/102445)
if macOS blocks the executable.

From a source checkout, run `go -C skills/year-in-diff build -o ../../year-in-diff .`
and then `./year-in-diff demo` (use `../../year-in-diff.exe` and
`.\year-in-diff.exe demo` on Windows). For an agent, copy the
`skills/year-in-diff` directory into its skills folder and put your built
executable inside the copied skill's `bin/` directory.

</details>

## Install the skill

For an agent that can run local commands, extract the **platform ZIP** into
the directory below. Create the directory if needed. If you already extracted
it, move the whole `year-in-diff` folder there. The name stays
`year-in-diff` across agents. On Windows, `~` means your user profile.

| Agent | Personal skills directory | GitHub CLI agent name |
| --- | --- | --- |
| Codex | `~/.agents/skills/` | `codex` |
| Cursor | `~/.cursor/skills/` | `cursor` |
| Grok CLI | `~/.grok/skills/` | `grok` |
| Gemini CLI | `~/.gemini/skills/` | `gemini-cli` |
| Qwen Code | `~/.qwen/skills/` | `qwen-code` |
| Claude Code | `~/.claude/skills/` | `claude-code` |
| GitHub Copilot CLI | `~/.copilot/skills/` | `github-copilot` |
| OpenCode | `~/.config/opencode/skills/` | `opencode` |

For example, in Codex you should have `~/.agents/skills/year-in-diff/SKILL.md`,
`references/` and `bin/year-in-diff` (or `bin/year-in-diff.exe`) together
under one `year-in-diff/` folder. On macOS or Linux, if execution fails with
“permission denied”, run `chmod u+x ~/.agents/skills/year-in-diff/bin/year-in-diff`
using your agent's path.

Start a **fresh session** in a writable project directory and try this.

> Use year-in-diff to run the offline demo. Show the first two ASCII cards
> here in a fixed-width code block, then wait for me to say “next”.

For a personal deck, try this after [setting up GitHub](#make-it-yours).

> Use year-in-diff for my 2026 GitHub activity only. Skip the raw response
> cache. Pick the highlights, show one ASCII card at a time and save the HTML.

<details>
<summary>Install the extracted bundle using GitHub CLI instead</summary>

From the folder containing the extracted `year-in-diff` directory, run
[gh skill install](https://cli.github.com/manual/gh_skill_install). Replace
`codex` with the name in the last column above.

```sh
gh skill install ./year-in-diff year-in-diff --from-local --scope user --agent codex
```

Check the executable permission as described above. Installing directly from
the GitHub source repository gives you [the skill instructions](skills/year-in-diff/SKILL.md)
and source. You still need the platform executable in `bin/` or on your PATH.

</details>

## Use any chat app

If your desktop app or bot can't run local skills, generate the deck locally.
For ASCII playback, open the generated `.txt` or paste approved cards into
chat and ask it to display one at a time in plain text. For AI curation,
follow the [summary and selection walkthrough](examples/chatbot-prompt.md).
Anything you paste or upload goes to that provider. Review the file first,
follow your organization's rules and keep credentials and raw responses local.
You can skip chat entirely and play the default deck.

## Include private pull requests

Choose **Include private repos** on the public site to open the separate
[private recap](https://private.yearenddiff.dev/).
Install the GitHub App once to choose repositories. When GitHub sends you
back, sign in to identify which pull requests are yours. On later visits
you can go straight to sign-in. The recap
covers your PRs across all accessible app installations. No private data
is sent to analytics or AI. Year-End Diff has no private recap database and
doesn’t save or log your credentials, activity or results. The Worker uses
request memory and asks GitHub to revoke the visitor token after collection.
Only aggregate cards and counts reach your tab.

GitHub’s read-only **Contents** permission also allows file access. Year-End
Diff uses it only for commit history and never requests files or diffs.
Existing installations need owner approval for the new permission.

Standard sign-in skips PR text and commits. Select **Check for AI credits**
for one sign-in to count blank descriptions and explicit AI credits in your
PRs and commit messages for the year. The Worker searches indexed default branches
across public activity and selected private repositories, then checks commits
on your selected PRs. Direct pushes can appear. The coverage panel breaks
down each source. Each commit ID counts once, even across forks. GitHub
access, indexing and request limits can leave gaps.
The private player hides names in the text view, Markdown and PNG exports.
Counts and timing can still identify work. Review them before sharing.
See [permissions, coverage and
data handling](apps/private-recap/README.md).

## Work accounts behind SSO

Use the [local work account guide](docs/work-account.md) with the
[beta bundles][beta-downloads].
The public username lookup can only read public profiles. If your employer restricts GitHub Apps, use the local skill with approved access. Keep work files off public sharing services.

## Make it yours

Use the executable path from [Run locally](#run-locally) in place of
`year-in-diff` below, or add its `bin/` directory to PATH. For GitHub, sign in
locally with `gh auth login` if needed. Pick your year and run these commands.

```sh
year-in-diff preflight --sources github
year-in-diff live --year 2026 --sources github --no-cache
```

To include GitHub Issues alongside PRs and commits, use
`--sources github,github-issues` in both commands. Repository names stay
hidden unless you add `--labels` to `live`. That includes names in the
local summary and deck, so review them before sharing.

Use the printed summary path with `year-in-diff play PATH_TO_SUMMARY` to replay.
For Jira Cloud, Linear, GitHub Issues, Confluence Cloud or Notion, see
[source setup](skills/year-in-diff/references/setup.md).

The deck adapts to the data it finds. Browse the [card catalog](skills/year-in-diff/references/cards.md)
for examples including how your PRs get reviewed, direct pushes to the default
branch, and a return to a repo after a long gap.
GitHub can also show repository creations, dated archives, and previously
active personal repositories that went quiet. A local HTML deck
and ASCII file work without an agent. With an agent, the same computed summary
drives the choice of cards and their quips.

### See your work across accounts

Use the [beta CLI][beta-downloads]
or build from source for these options. Each GitHub run shows how many
repository owners appear in your activity. The **Where you contributed**
card breaks down your PRs, reviews given and commits by owner. For a private
PR percentile in each organization, add `--org` to your local run.

```sh
year-in-diff live --year 2026 --sources github --org studio --org lab
```

The [card catalog](skills/year-in-diff/references/cards.md) describes the
additional stories available from source. The local GitHub collector applies
the same credit and coding app rules across the records it can read. It also
checks merge and squash messages linked to your merged PRs. Local totals
can differ from public samples due to permissions, coverage and time zone.
Use `--chronotype` for the optional commit-hour cards.

If you operate dedicated agent accounts, name them explicitly. Include
`[bot]` for a GitHub App and quote the list so the shell preserves it.

```sh
year-in-diff live --year 2026 --sources github,github-issues --agents 'builder[bot],release-helper'
```

**You and your agents** compares PRs opened. Separate cards show each
agent’s authored work and how many distinct agent PRs you reviewed.
Your personal totals and share card stay separate. Read the
[coverage details](skills/year-in-diff/references/setup.md#github-owners-and-agents)
before interpreting counts for shared accounts.

## Your data

Your recap uses activity attributed to your accounts. Repository, owner and agent
labels are masked by default. Commit-hour patterns and your organization PR percentile
are opt-in. Your share card contains aggregate counts.

The executable prints where the summary and raw response cache are stored, along
with a deletion command. Use `--no-cache` to skip raw response storage.
The CLI retries temporary GitHub read failures and checks that search pages
match their reported counts. A persistently incomplete week is never cached.
If the requested GitHub source fails, rerun the same command later. Completed
weeks can be reused with caching enabled.
[Storage and privacy details](skills/year-in-diff/references/setup.md#modes-and-local-files).

## Feedback

Try the bundled demo first so we can reproduce install problems with synthetic data.
[Report a problem](https://github.com/NimbleEngineer21/year-end-diff/issues/new?template=bug-report.yml)
with your version, platform, and redacted error text.

## License and maintenance

[MIT](LICENSE). NimbleEngineer21 maintains the official repository. Forks and
independent adaptations are welcome under the license.
[Adapter guide and test commands](CONTRIBUTING.md).
