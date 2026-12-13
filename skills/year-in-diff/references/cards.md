# Card catalog

The summary contains only eligible IDs. Choose from that list. Cover and share
bookend a deck. Choose 12–18 when sufficient data is available. Keep quips to
one short sentence. Describe a change in activity without assigning a cause.

| Card ID | What the script measures |
| --- | --- |
| `cover` | The selected local calendar year |
| `totals` | Available headline activity totals |
| `orgs` | Personal PRs opened, reviews given and commits grouped by repository owner |
| `percentile` | With `--org`, the viewer’s PR percentile among visible active members in each requested organization |
| `agents` | With `--agents`, personal and agent PRs opened in the year, shown separately |
| `agent_activity` | Each listed account’s PRs, indexed default-branch commits and, with GitHub Issues, issues opened |
| `agent_reviews` | Distinct PRs by listed agents that the viewer reviewed this year, even if opened earlier |
| `prs` | The viewer's pull requests opened in the year |
| `merges` | The viewer's pull requests merged in the year |
| `reviews_given` | Reviews the viewer submitted on other authors’ PRs, including PRs opened by bots |
| `reviews_received` | Human reviews of the viewer’s PRs, excluding self-reviews |
| `workflow` | PRs opened by the viewer, grouped by the observed review path through the recap period. Each PR counts once. A review from another human takes precedence, then an unavailable reviewer, automation, self-review, and no recorded review. |
| `direct_pushes` | Recorded ordinary pushes by the viewer to the current default branch of repositories checked. PR merges, force pushes, and deployments are separate events. |
| `ai_credits` | Explicit AI credit lines in the viewer’s PR descriptions, merge or squash messages attached to their merged PRs, and authored commit messages. Each document counts at most once. Repeated commit SHAs count once. A maintainer may have written a merge message. |
| `minimalist` | At least two blank PR descriptions. Null, empty and whitespace-only descriptions count. Missing fields are excluded from this sample. |
| `orchestrator` | Percentage of known PR descriptions with explicit AI credits, including blanks in the denominator. Requires at least two matches and three records. Falls back to the same test on authored commit messages alone. |
| `night_shift` | With `--chronotype`, at least two AI-credited commits authored from 00:00 to 05:59 UTC. |
| `ai_reviews` | Distinct PRs reviewed this year from recognized GitHub coding apps (Copilot, Claude, Cursor, Devin or Codex) or people whose PR description explicitly credits AI. Separate from user-specified `--agents`. |
| `ai_approval` | Median elapsed time from opening to first recorded approval by the viewer, for at least three such PRs with that approval in the year. Includes waiting time. |
| `commit_burst` | Largest sum of additions across at least three non-merge commits in one repo within ten minutes, shown from 1,000 additions. Uses author timestamps. |
| `commits` | Visible GitHub authored commits |
| `tickets` | Tickets opened within the viewer's issue scope |
| `tickets_done` | Tickets resolved or closed within the viewer's issue scope |
| `docs` | Pages created or last edited by the viewer |
| `top_repos` | Up to five repositories by opened PRs, authored commits and reviews given |
| `repo_lifecycle` | GitHub-recorded creations, dated archives on personally owned non-fork repositories, and previously active personal repositories without visible work this year |
| `outside_repos` | Repositories outside the viewer’s personal account, the viewer’s PRs, reviews and commits there, and the subset GitHub detects as licensed public repositories |
| `new_org_work` | Organizations present in this year’s fetched code activity and absent from the prior-year data, when prior-year organization work is visible |
| `repo_range` | Distinct repositories across those same activities |
| `taste_shift` | Highest-activity repository for each quarter with visible work, when leaders differ |
| `first_repo` | A repository active this year and absent from the visible prior year |
| `rare_repo` | A repository with a single contribution this year |
| `deep_cut` | A single-activity return to a repository from the prior year |
| `repo_comeback` | Longest gap of at least 90 local calendar days between a viewer's visible contributions to the same repo, with the return in the recap year |
| `year_over_year` | PRs opened, commits authored, and reviews given across both years |
| `review_duet` | The viewer's busiest mutual review exchange, counted in both directions |
| `code_twin` | Repositories shared in the viewer's exchanges with one review collaborator |
| `commit_mix` | Commit prefixes using the Conventional Commits categories and other |
| `chronotype` | Opt-in local-hour histogram of authored commits |
| `monthly` | Monthly totals of the viewer's opened PRs, reviews given, commits, tickets and pages |
| `peak_month` | The highest-activity month from that same series |
| `active_days` | Distinct local dates with work in that same series |
| `streak` | Longest run of consecutive local active dates |
| `weekdays` | Active dates grouped by weekday |
| `projects` | Ticket activity grouped by project |
| `spaces` | Pages grouped by space or Notion parent |
| `archetype` | The largest activity category in the viewer's mix |
| `quiz` | Multiple-choice question with an answer computed from the summary |
| `haiku` | Three lines about the year |
| `share` | Aggregate highlight stats formatted for a portrait PNG |
| `empty` | A compact state when the connected sources return no eligible activity |

Changing lanes, first repo, rare repo and deep cut require `live --labels`.
First repo, deep cut, and year-over-year cards require visible prior-year work.
Review duet and code twin count human partners and hide their names.
Comeback cards use the reporting and preceding calendar years and honor repo
label masking. Default HTML exports can extend the replay with unused cards
that are eligible for export. Explicit selections define their own replay.
Percentile ties count halfway through the tied group. The renderer assigns each
selected card its own motif and rotates adjacent gradients.

Repository inactivity represents a gap in the viewer's recorded work. Archive
counts use GitHub's archive timestamps. Organization comparisons use work
activity and do not infer membership dates.


The credit card looks for known assistant trailers and explicit generation
statements. It can miss credits or match quoted examples. It does not
estimate the percentage of code generated. Batches, rebases, imports and
generated files can change the burst count. Preserve those qualifications
when describing the cards. The local collector drops newly fetched body
and full message fields before caching. Existing commit headlines and PR
titles can still appear in the response cache. Use `--no-cache` to skip it.
