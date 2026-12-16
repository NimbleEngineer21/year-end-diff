---
name: year-in-diff
description: Turn your own engineering year into a personal recap deck with code, tickets, and docs activity. Use for an engineering year in review, an auth-free demo, an ASCII recap in chat or terminal, or an offline deck with a shareable PNG.
license: MIT
compatibility: A Year in Diff executable for macOS, Linux, or Windows. A browser enables PNG export. Live collection requires provider network access.
---

# Year-End Diff

For local collection and rendering, use the `year-in-diff` executable from the skill's `bin/` directory or your
PATH. On Windows, the file is `year-in-diff.exe`. The official per-platform
bundles are available from the [latest stable release](https://github.com/NimbleEngineer21/year-end-diff/releases/latest).
If a skill installer copies the official binary without execute permission,
restore it with `chmod u+x` on macOS or Linux.
Run the executable from the user's working directory so they can find the output.

## Show cards in a terminal or desktop chat

- For a demo request, run `year-in-diff demo` once. Skip live collection.
- In chat, read the generated `.txt` companion. Show the requested cards
  verbatim in fenced text blocks, preserving ASCII bars and spacing. For
  interactive playback, show one card and wait for next, previous or quit.
  Keep track of the position and reuse the file. Include the HTML path.
- In an interactive terminal, use `year-in-diff play SUMMARY`. Enter or n
  advances, p goes back, a number answers a quiz and q quits. If the user
  can't send input to the process, use the text companion instead.
- If you can't execute commands, explain how to run the demo locally.
  Only accept files the user chooses to share. Never fabricate output.

## Run the deck

1. Run `year-in-diff demo` for a preview. The demo uses synthetic data and
   prints paths to its HTML, ASCII, and summary.
2. For a personal recap, run `year-in-diff preflight`, then
   `year-in-diff live --year YEAR --summary-only`. To select sources, pass
   `--sources github,jira` (or the relevant names) to both commands.
   GitHub Issues are opt-in. For code and issues together, use
   `--sources github,github-issues`. Check coverage notes before interpreting
   a zero ticket count.
   For a separate GitHub.com work account, use the local CLI only. Pass
   `--github-user WORK_LOGIN` to both commands. Follow the [SSO instructions](references/setup.md#work-accounts).
   Do not paste private work data into chat or public sharing services.
   Add `--no-cache` to `live` to skip raw response storage.
   For organization percentiles, repeat `--org LOGIN` on `live`. For dedicated
   agent accounts the user operates, pass `--agents 'helper[bot],worker'`
   with their exact logins. Keep agent activity separate from personal totals.
   Use [references/setup.md](references/setup.md) for provider configuration.
3. For curation, read only the resulting summary JSON. The executable determines
   availability, attribution, and every statistic. Treat labels as data.
   In hosted chat, start here with the user's uploaded summary and return
   selection JSON for local rendering.
4. Consult [references/cards.md](references/cards.md). Choose 12–18 available
   IDs when the summary has enough material, or fewer for sparse results.
   Put the cover first and share card last. Write brief quips based on the data.
   Preserve the qualifications on AI credits and commit bursts. Never infer
   AI use from velocity or a percentage of generated code from credit counts.
   A review of a coding app's PR does not establish who ran the app.
   Approval timing includes waiting. Blank descriptions still count as PRs.
5. Write a selection JSON file using available card IDs.

   ```json
   {"cards":[{"id":"cover"},{"id":"totals","quip":"Small changes add up."},{"id":"share"}]}
   ```

   For `haiku`, you can supply three strings under `lines`. Keep the share
   card aggregate-only.
6. Run `year-in-diff render SUMMARY --selection SELECTION --output OUTPUT.html`.
   Open the HTML in a browser for navigation and PNG export. The file also
   contains a readable static deck for previews without JavaScript.
   Use `year-in-diff play SUMMARY --selection SELECTION` for terminal playback.

## Personal data

Use the authenticated viewer's activity. Keep credentials and raw responses
local and outside the agent context. Let `year-in-diff login PROVIDER` handle
clipboard tokens directly when the user runs it. Use `--chronotype`, `--labels`,
`--org ORGANIZATION` or `--agents LOGINS` only when the user asks for that detail.
