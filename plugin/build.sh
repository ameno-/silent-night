#!/bin/sh
set -e
cd "$(dirname "$0")/silent-night"
npm run build
npm run validate
