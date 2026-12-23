#!/bin/sh
# Fetch the Walzer checkout used for headless rendering and for the sample files the page serves.
set -e
cd "$(dirname "$0")/.."
mkdir -p vendor
[ -d vendor/walzer ] || git clone -q https://github.com/DominikScholz/walzer.git vendor/walzer
cd vendor/walzer
git checkout -q 45fb9de26cd9ab716c5fda67b9acb0ff6dddb4ea
[ -d node_modules ] || npm ci --ignore-scripts
node scripts/build-parser.mjs
