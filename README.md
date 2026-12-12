# Year-End Diff

**Your engineering year, one card at a time.**

Turn a year of pull requests, reviews, tickets, and docs into a personal deck.
Play it in your browser, revisit it in your terminal, or share a portrait PNG.

[![CI](https://github.com/NimbleEngineer21/year-in-diff/actions/workflows/ci.yml/badge.svg)](https://github.com/NimbleEngineer21/year-in-diff/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-5942d2)](LICENSE)
[![Go](https://img.shields.io/badge/built%20with-Go-00ADD8)](#run-locally)

[Play a public recap](https://nimbleengineer21.github.io/year-in-diff/) · [Run locally](#run-locally) · [Install the skill](#install-the-skill) · [Use any chat app](#use-any-chat-app)

**On the web**, enter a GitHub username to see public pull request activity.
No login, ads or AI subscription required. Share a link to your finale so
friends can replay it or choose **Make yours**. The link includes your handle.
The site measures anonymous playback and sharing with PostHog, excluding
usernames, repository names, URLs and session recordings.
[Browse the web source](https://github.com/NimbleEngineer21/year-in-diff/tree/feat/public-recap).

**On your computer**, use the open-source `year-in-diff` tool with or without
an agent. The demo, ASCII playback and rendering work offline. Local decks
have no analytics. Live collection uses your chosen providers and permissions.

## Run locally

1. Download the [latest platform ZIP](https://github.com/NimbleEngineer21/year-in-diff/releases/latest).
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
a 1080 × 1350 card. **Share card** opens the aggregate recap.

<details>
<summary>Preview the synthetic deck</summary>

<img src="docs/demo.gif" alt="Portrait demo with yearly totals, reviews, a quiz and a share card" width="420">

</details>

<details>
<summary>Verify a download or build from source</summary>

Verify your platform archive with the GitHub CLI. This example uses Apple Silicon.

```sh
gh attestation verify year-in-diff_darwin_arm64.zip --repo NimbleEngineer21/year-in-diff
```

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

## Make it yours

Use the executable path from [Run locally](#run-locally) in place of
`year-in-diff` below, or add its `bin/` directory to PATH. For GitHub, sign in
locally with `gh auth login` if needed. Pick your year and run these commands.

```sh
year-in-diff preflight --sources github
year-in-diff live --year 2026 --sources github --no-cache
```

Use the printed summary path with `year-in-diff play PATH_TO_SUMMARY` to replay.
For Jira Cloud, Linear, GitHub Issues, Confluence Cloud or Notion, see
[source setup](skills/year-in-diff/references/setup.md).

The deck adapts to the data it finds. Browse the [card catalog](skills/year-in-diff/references/cards.md)
for examples ranging from a review duet to work on other owners' repositories.
GitHub can also show repository creations, dated archives, and previously
active personal repositories that went quiet. A local HTML deck
and ASCII file work without an agent. With an agent, the same computed summary
drives the choice of cards and their quips.

GitHub totals combine visible work from your personal repositories and
every organization your token can access. An optional percentile uses the
single organization you name. Each tracker or docs provider uses one configured
account, site, or workspace per run.

## Your data

Your recap uses activity attributed to your accounts. Repository labels are
masked by default. Commit-hour patterns and your organization PR percentile
are opt-in. Your share card contains aggregate counts.

The executable prints where the summary and raw response cache are stored, along
with a deletion command. Use `--no-cache` to skip raw response storage.
[Storage and privacy details](skills/year-in-diff/references/setup.md#modes-and-local-files).

## Feedback

Try the bundled demo first so we can reproduce install problems with synthetic data.
[Report a problem](https://github.com/NimbleEngineer21/year-in-diff/issues/new?template=bug-report.yml)
with your version, platform, and redacted error text.

## License and maintenance

[MIT](LICENSE). NimbleEngineer21 maintains the official repository. Forks and
independent adaptations are welcome under the license.
[Adapter guide and test commands](CONTRIBUTING.md).
