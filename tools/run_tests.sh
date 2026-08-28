#!/usr/bin/env bash
# run_tests.sh — the whole suite, in the order that makes a failure readable.
#
#   bash tools/run_tests.sh            # everything
#   bash tools/run_tests.sh --quick    # skip the two suites that boot a browser-ish environment
#
# Order matters: the catalog audit checks the *data*, the engine test checks the *calculator*,
# datasets/core check what the content generator derived from them, and only then is it worth
# building a page (smoke) or booting the React bundle (react) or the REST API (api).
set -euo pipefail
cd "$(dirname "$0")/.."

run() { printf '\n\033[1m── %s\033[0m\n' "$1"; shift; "$@"; }

run "catalog  · official taxonomy + completeness audit" node tools/tests/catalog.test.mjs
run "engine   · formula simulator vs goldens"           node tools/tests/engine.test.mjs
run "datasets · payload shape + Python cross-check"     node tools/tests/datasets.test.mjs
run "core     · authored lessons (13 flagships, 17 exercises)" node tools/tests/core.test.mjs

if [[ "${1:-}" != "--quick" ]]; then
  run "site     · GitHub Pages bundle renders in jsdom"  node tools/tests/smoke.test.mjs
  run "react    · the React/Zustand app boots in jsdom" node tools/tests/react.test.mjs
  run "api      · REST contract + grading truthfulness" node backend/tests/api.test.mjs
fi

printf '\n\033[1;32mall suites green\033[0m\n'
