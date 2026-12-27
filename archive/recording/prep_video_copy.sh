#!/bin/bash
# Make the separate video copy of the two repos without touching the live checkout.
#
#   PATCH_DIR=/path/to/patches ./prep_video_copy.sh
#
# Defaults (all overridable):
#   LIVE_ROOT=$HOME/dev/openclaw-challenge
#   LIVE_SILENT=$LIVE_ROOT/silent-night      (the owner's live checkout; read only)
#   LIVE_TAX=$LIVE_ROOT/tax-estate-room      (the owner's live checkout; read only)
#   VIDEO_ROOT=$LIVE_ROOT/video
#   PATCH_DIR=$LIVE_ROOT/patches
#   SILENT_COMMIT=1509c64   TAX_COMMIT=f024850
#   PATCH files: $PATCH_DIR/silent-night.patch and $PATCH_DIR/tax-estate-room.patch
#
# It clones the live repos (read-only, --no-hardlinks) into VIDEO_ROOT, checks
# out the two commits, applies the patches, copies the existing Walzer,
# playwright and npm node_modules from the live checkout (read-only), and builds
# the plugin in the copy. Nothing under LIVE_SILENT or LIVE_TAX is written.

set -euo pipefail

LIVE_ROOT="${LIVE_ROOT:-$HOME/dev/openclaw-challenge}"
LIVE_SILENT="${LIVE_SILENT:-$LIVE_ROOT/silent-night}"
LIVE_TAX="${LIVE_TAX:-$LIVE_ROOT/tax-estate-room}"
VIDEO_ROOT="${VIDEO_ROOT:-$LIVE_ROOT/video}"
PATCH_DIR="${PATCH_DIR:-$LIVE_ROOT/patches}"
SILENT_COMMIT="${SILENT_COMMIT:-1509c64}"
TAX_COMMIT="${TAX_COMMIT:-f024850}"
SILENT_PATCH="${SILENT_PATCH:-$PATCH_DIR/silent-night.patch}"
TAX_PATCH="${TAX_PATCH:-$PATCH_DIR/tax-estate-room.patch}"

while [ $# -gt 0 ]; do
  case "$1" in
    --patch-dir) PATCH_DIR="$2"; SILENT_PATCH="$PATCH_DIR/silent-night.patch"; TAX_PATCH="$PATCH_DIR/tax-estate-room.patch"; shift 2 ;;
    --video-root) VIDEO_ROOT="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

DEST_SILENT="$VIDEO_ROOT/silent-night"
DEST_TAX="$VIDEO_ROOT/tax-estate-room"

die() { echo "prep: $*" >&2; exit 1; }

export PATH="$HOME/.local/node/bin:$HOME/.local/npm-global/bin:$HOME/bin:$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

[ -d "$LIVE_SILENT/.git" ] || die "live silent-night repo not found: $LIVE_SILENT"
[ -d "$LIVE_TAX/.git" ] || die "live tax-estate-room repo not found: $LIVE_TAX"
[ -s "$SILENT_PATCH" ] || die "silent-night patch not found: $SILENT_PATCH"
[ -s "$TAX_PATCH" ] || die "tax-estate-room patch not found: $TAX_PATCH"

# Never write inside either live checkout.
for live in "$LIVE_SILENT" "$LIVE_TAX"; do
  case "$(realpath -m "$DEST_SILENT")/" in "$(realpath -m "$live")/"*) die "video copy would be inside the live repo $live" ;; esac
  case "$(realpath -m "$DEST_TAX")/" in "$(realpath -m "$live")/"*) die "video copy would be inside the live repo $live" ;; esac
  case "$(realpath -m "$live")/" in "$(realpath -m "$DEST_SILENT")/"*) die "live repo is inside the video copy: $live" ;; esac
  case "$(realpath -m "$live")/" in "$(realpath -m "$DEST_TAX")/"*) die "live repo is inside the video copy: $live" ;; esac
done

if [ -e "$DEST_SILENT" ] || [ -e "$DEST_TAX" ]; then
  if [ "${FORCE:-0}" = 1 ]; then
    rm -rf "$DEST_SILENT" "$DEST_TAX"
  else
    die "video copy already exists at $VIDEO_ROOT; remove it or pass --force"
  fi
fi
mkdir -p "$VIDEO_ROOT"

echo "prep: cloning $LIVE_SILENT at $SILENT_COMMIT"
git clone -q --no-hardlinks "$LIVE_SILENT" "$DEST_SILENT"
git -C "$DEST_SILENT" checkout -q --detach "$SILENT_COMMIT"
echo "prep: cloning $LIVE_TAX at $TAX_COMMIT"
git clone -q --no-hardlinks "$LIVE_TAX" "$DEST_TAX"
git -C "$DEST_TAX" checkout -q --detach "$TAX_COMMIT"

echo "prep: applying patches"
git -C "$DEST_SILENT" apply --whitespace=nowarn "$SILENT_PATCH"
git -C "$DEST_TAX" apply --whitespace=nowarn "$TAX_PATCH"

# Reuse the existing dependency trees by copying them (the live repos are only read).
copy_dir() {
  local src="$1" dst="$2"
  [ -d "$src" ] || return 0
  mkdir -p "$(dirname "$dst")"
  cp -a "$src" "$dst"
  echo "prep: copied $src"
}
copy_dir "$LIVE_SILENT/vendor" "$DEST_SILENT/vendor"
if [ ! -d "$DEST_SILENT/vendor/walzer" ] && [ -d "$LIVE_SILENT/tools/vendor/walzer" ]; then
  mkdir -p "$DEST_SILENT/vendor"
  cp -a "$LIVE_SILENT/tools/vendor/walzer" "$DEST_SILENT/vendor/walzer"
  echo "prep: copied $LIVE_SILENT/tools/vendor/walzer"
fi
copy_dir "$LIVE_SILENT/node_modules" "$DEST_SILENT/node_modules"
copy_dir "$LIVE_SILENT/plugin/silent-night/node_modules" "$DEST_SILENT/plugin/silent-night/node_modules"

if [ ! -d "$DEST_SILENT/plugin/silent-night/node_modules" ]; then
  die "no plugin node_modules to copy from $LIVE_SILENT/plugin/silent-night/node_modules"
fi
if [ ! -d "$DEST_SILENT/vendor/walzer/node_modules/playwright-core" ] && [ ! -d "$DEST_SILENT/node_modules/playwright-core" ]; then
  die "playwright-core was not found in the copied vendor or node_modules"
fi

echo "prep: building the plugin in the video copy"
BUILD_STATE="$(mktemp -d "${TMPDIR:-/tmp}/sn-plugin-build.XXXXXX")"
trap 'rm -rf "$BUILD_STATE"' EXIT
mkdir -p "$BUILD_STATE/state"
OPENCLAW_STATE_DIR="$BUILD_STATE/state" OPENCLAW_CONFIG_PATH="$BUILD_STATE/state/openclaw.json" \
  bash "$DEST_SILENT/plugin/build.sh"
rm -rf "$BUILD_STATE"
trap - EXIT
[ -f "$DEST_SILENT/plugin/silent-night/dist/index.js" ] || die "plugin build did not produce dist/index.js"

echo "prep: done"
echo "  silent-night:    $DEST_SILENT"
echo "  tax-estate-room: $DEST_TAX"
echo "  live repos were not written to:"
echo "    $LIVE_SILENT"
echo "    $LIVE_TAX"
