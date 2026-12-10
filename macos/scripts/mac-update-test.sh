#!/bin/bash
# Runs the real update helper against the DMG that was just built, on a build
# Mac. It installs an "old" copy in the personal Applications folder, then checks
# that a good update replaces it and that bad updates leave it alone.
#
# Only for build machines: it writes to ~/Applications/Syllorbit.app.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "This test replaces ~/Applications/Syllorbit.app, so it only runs on a build Mac." >&2; exit 1; }
VERSION="$(node -p "require('./package.json').version")"
DMG="$PWD/$(ls release/*.dmg | head -1)"
BUILT="$(ls -d release/mac*/Syllorbit.app | head -1)"
APP="$HOME/Applications/Syllorbit.app"
HASH="$(shasum -a 256 "$DMG" | cut -c1-64)"
HELPER="$(mktemp)"
node -e "process.stdout.write(require('./electron/update-host.cjs').mac)" > "$HELPER"
fail() { echo "FAIL $1" >&2; exit 1; }
ok() { echo "PASS $1"; }

install_old() {
  pkill -f "$APP/Contents/MacOS/" 2>/dev/null || true
  rm -rf "$APP" "$HOME/Applications"/.syllorbit-update.*
  mkdir -p "$HOME/Applications"
  ditto "$BUILT" "$APP"
  echo old > "$APP/Contents/Resources/old-copy-marker"
}
# When it fails the helper shows a message and waits for a click. Nobody is at a
# build Mac to click it, so the message is closed for as long as the helper runs.
run_helper() { # file hash version app restart
  SY_PARENT=999999 SY_FILE="$1" SY_HASH="$2" SY_VERSION="$3" SY_APP="$4" SY_RESTART="$5" /bin/sh "$HELPER" &
  local helper=$! waited=0
  while kill -0 "$helper" 2>/dev/null; do
    pkill -x osascript 2>/dev/null || true
    waited=$((waited+1)); [ "$waited" -lt 300 ] || { kill "$helper" 2>/dev/null || true; fail "the helper did not finish in five minutes"; }
    sleep 1
  done
  wait "$helper"
}
untouched() { [ -f "$APP/Contents/Resources/old-copy-marker" ] && [ -z "$(ls -d "$HOME/Applications"/.syllorbit-update.* 2>/dev/null)" ]; }

echo "== A package that does not match its signed hash is refused"
install_old
if run_helper "$DMG" "$(printf '0%.0s' {1..64})" "$VERSION" "$APP" no; then fail "wrong hash was accepted"; fi
untouched || fail "the installed app changed after a refused package"
ok "wrong hash refused, installed app untouched"

echo "== A damaged download is refused"
BAD="$(mktemp -d)/Syllorbit-$VERSION-damaged.dmg"
head -c 4000000 "$DMG" > "$BAD"
install_old
if run_helper "$BAD" "$(shasum -a 256 "$BAD" | cut -c1-64)" "$VERSION" "$APP" no; then fail "damaged image was accepted"; fi
untouched || fail "the installed app changed after a damaged image"
ok "damaged image refused, installed app untouched"

echo "== A package with a different version than the signed one is refused"
install_old
if run_helper "$DMG" "$HASH" "9.9.9" "$APP" no; then fail "wrong version was accepted"; fi
untouched || fail "the installed app changed after a version mismatch"
ok "version mismatch refused, installed app untouched"

echo "== An app outside Applications is never replaced"
ELSEWHERE="$(mktemp -d)/Syllorbit.app"
ditto "$BUILT" "$ELSEWHERE"; echo old > "$ELSEWHERE/Contents/Resources/old-copy-marker"
if run_helper "$DMG" "$HASH" "$VERSION" "$ELSEWHERE" no; then fail "an app outside Applications was replaced"; fi
[ -f "$ELSEWHERE/Contents/Resources/old-copy-marker" ] || fail "the app outside Applications changed"
ok "app outside Applications left alone"

echo "== A good update replaces the app and starts it"
install_old
run_helper "$DMG" "$HASH" "$VERSION" "$APP" yes || fail "the helper failed on a good update"
[ ! -e "$APP/Contents/Resources/old-copy-marker" ] || fail "the old app is still in place"
codesign --verify --deep --strict "$APP" || fail "the replaced app does not verify"
[ "$(defaults read "$APP/Contents/Info" CFBundleShortVersionString)" = "$VERSION" ] || fail "the replaced app has the wrong version"
pgrep -f "$APP/Contents/MacOS/" >/dev/null || fail "the new app is not running"
[ -z "$(ls -d "$HOME/Applications"/.syllorbit-update.* 2>/dev/null)" ] || fail "the staging folder was left behind"
[ -z "$(xattr -r "$APP" 2>/dev/null | grep com.apple.quarantine || true)" ] || echo "note: quarantine flags present (left as macOS set them)"
sleep 10
pgrep -f "$APP/Contents/MacOS/" >/dev/null || fail "the new app stopped shortly after starting"
ok "good update installed, verified and running"
pkill -f "$APP/Contents/MacOS/" 2>/dev/null || true
hdiutil info | grep -q syllorbit-mount && fail "a disk image was left mounted"
echo "Update helper checks passed"
