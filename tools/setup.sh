#!/bin/sh
# Demo recording only: fetch the Walzer checkout whose playwright-core plugin/tools/ai_lab_run.sh uses to drive the browser.
# The plugin, the room and tools/check.mjs do not need it.
set -e
cd "$(dirname "$0")/.."
mkdir -p vendor
[ -d vendor/walzer ] || git clone -q https://github.com/DominikScholz/walzer.git vendor/walzer
cd vendor/walzer
git checkout -q 45fb9de26cd9ab716c5fda67b9acb0ff6dddb4ea
[ -d node_modules ] || npm ci --ignore-scripts
node scripts/build-parser.mjs
