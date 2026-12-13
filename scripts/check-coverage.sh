#!/usr/bin/env bash
# Run from the repository root with Go, Node and Playwright installed.
set -euo pipefail
export YID_FIXTURE_DIR="$PWD/output/decks"
mkdir -p output/coverage
# Never combine a previous run's browser hits with this one.
export YID_BROWSER_COVERAGE
YID_BROWSER_COVERAGE=$(mktemp -d "$PWD/output/coverage/browser.XXXXXXXX")
profile=output/coverage/go.out
go -C skills/year-in-diff test -race -count=1 -coverprofile="../../$profile" ./...
awk 'NR > 1 { total += $2; if ($3 > 0) hit += $2 }
  END {
    if (!total || hit * 100 < total * 85) {
      print "Go statement coverage below 85%"
      exit 1
    }
  }' "$profile"

node apps/private-recap/build.mjs
node --experimental-test-coverage --test-coverage-lines=85 --test-coverage-branches=85 \
  --test-coverage-functions=85 --test-coverage-include='apps/links/worker.mjs' \
  --test-coverage-include='apps/private-recap/*.mjs' \
  --test-coverage-exclude='apps/private-recap/{build,register}.mjs' --test tests/*.test.mjs
node tests/browser.mjs output/decks
node tests/review-duet.mjs output/decks/site.html
node tests/browser-coverage.mjs
