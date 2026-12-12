## Test your work account locally

Download the ZIP for your platform (Apple Silicon uses `darwin_arm64`),
verify it against `SHA256SUMS`, and extract it. Run the following from the
extracted folder that contains `year-in-diff/`. Use PowerShell on Windows
and add `.exe` to the executable name.

Use an approved computer and a current GitHub CLI. Check `gh auth status
--hostname github.com` locally. If the work account is missing, start your
organization’s SSO session in a browser, then use `gh auth login --hostname
github.com --web` and select your work account. Follow your organization’s
[SSO authorization policy](https://docs.github.com/en/enterprise-cloud@latest/authentication/authenticating-with-single-sign-on/authorizing-an-app-for-single-sign-on).
Signing into GitHub CLI can change the active account. The following recap
commands leave the active account alone.

Replace `WORK_LOGIN` with your own GitHub.com work login, including any
enterprise suffix. Use an account already authorized in GitHub CLI.

```sh
./year-in-diff/bin/year-in-diff preflight --github-user WORK_LOGIN
./year-in-diff/bin/year-in-diff live --github-user WORK_LOGIN --year 2026
```

Preflight verifies the account identity with GitHub. It cannot guarantee
access to any particular repository. Collection covers your own activity
visible to that account. This mode skips the raw cache, masks repository
labels by default and writes a local summary, HTML deck and ASCII file to
an account-specific folder. Keep these files private. It uses GitHub CLI's
existing authorization in memory and does not save a new credential.
No Pages, PostHog, Copilot or third-party service receives your work recap.

For terminal playback use `./year-in-diff/bin/year-in-diff play PATH_TO_SUMMARY`
with the printed summary path. The ZIP also contains the agent skill and
setup guide. This beta targets GitHub.com, including SSO, with no support for
self-hosted servers or separate ghe.com domains.
