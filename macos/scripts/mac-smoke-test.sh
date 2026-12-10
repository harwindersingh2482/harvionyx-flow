#!/bin/bash
# A quick check on a real Mac after the build: does the key helper work, and
# does the packaged app start and stay up? Results are printed; screenshots and
# logs go to the smoke folder.
#
# The script fails (exit 1) when any check fails. Watching the keyboard needs a
# permission that only a person can grant in System Settings, so on GitHub's
# hosted Macs those checks are reported as UNAVAILABLE instead of FAIL. Run the
# script on your own Mac, with the permission granted, to cover them.
set -u
cd "$(dirname "$0")/.."
HELPER="native/mac/HarvionyxKeyHelper"
OUT="smoke"
rm -rf "$OUT" && mkdir -p "$OUT"
pass=0; fail=0; unavailable=0
check() { if [ "$2" = "0" ]; then echo "PASS $1"; pass=$((pass + 1)); else echo "FAIL $1"; fail=$((fail + 1)); fi; }
skip() { echo "UNAVAILABLE $1 ($2)"; unavailable=$((unavailable + 1)); }

echo "== Key helper on its own"
if [ ! -x "$HELPER" ]; then
  echo "FAIL key helper is missing or not executable"; fail=$((fail + 1))
else
  "$HELPER" > "$OUT/helper.log" 2> "$OUT/helper.err" &
  HELPER_PID=$!
  sleep 2
  "$HELPER" --simulate-hold; echo "simulate exit $?"
  sleep 1
  kill "$HELPER_PID" 2>/dev/null
  wait "$HELPER_PID" 2>/dev/null; echo "helper exit $?"
  echo "--- helper output"; cat "$OUT/helper.log"; echo "--- helper errors"; cat "$OUT/helper.err"
  grep -q '"ready"' "$OUT/helper.log"; check "watcher started" $?
  if grep -q '"down"' "$OUT/helper.log"; then
    check "Right Option press seen" 0
    grep -q '"held"' "$OUT/helper.log"; check "hold heartbeat seen" $?
    grep -q '"up"' "$OUT/helper.log"; check "Right Option release seen" $?
  elif [ -n "${GITHUB_ACTIONS:-}" ]; then
    # No key event arrived at all: the hosted Mac did not allow keyboard access.
    for name in "Right Option press seen" "hold heartbeat seen" "Right Option release seen"; do
      skip "$name" "keyboard access cannot be granted on a hosted Mac"
    done
  else
    check "Right Option press seen" 1
    check "hold heartbeat seen" 1
    check "Right Option release seen" 1
  fi
  "$HELPER" --foreground; check "app in front readable" $?
  "$HELPER" --field; check "focused field readable" $?
  "$HELPER" --audio-check; check "system sound readable" $?
fi

echo "== Packaged app"
APP="$(ls -d release/mac*/Syllorbit.app 2>/dev/null | head -1)"
if [ -z "$APP" ]; then
  echo "FAIL packaged app not found"; fail=$((fail + 1))
else
  "$APP/Contents/MacOS/Syllorbit" > "$OUT/app.log" 2>&1 &
  APP_PID=$!
  sleep 25
  kill -0 "$APP_PID" 2>/dev/null; check "app still running after 25 s" $?
  pgrep -fl HarvionyxKeyHelper; check "app started the key helper" $?
  ! grep -E -i "uncaught|unhandled|cannot find module|TypeError|ReferenceError|SyntaxError" "$OUT/app.log"; check "no startup errors in the app log" $?
  screencapture -x "$OUT/desktop.png" 2>/dev/null
  "$HELPER" --simulate-hold
  sleep 2
  screencapture -x "$OUT/after-hold.png" 2>/dev/null
  echo "== Bar over a full-screen app (screenshots only)"
  open -a Safari; sleep 5
  osascript -e 'tell application "Safari" to activate' -e 'delay 1' -e 'tell application "System Events" to tell process "Safari" to set value of attribute "AXFullScreen" of window 1 to true' 2>&1 \
    || osascript -e 'tell application "System Events" to keystroke "f" using {control down, command down}' 2>&1
  sleep 6
  osascript -e 'tell application "System Events" to tell process "Safari" to get value of attribute "AXFullScreen" of window 1' 2>&1
  screencapture -x "$OUT/fullscreen.png" 2>/dev/null
  echo "--- app output (last lines)"; tail -30 "$OUT/app.log"
  echo "--- app data"
  DATA="$HOME/Library/Application Support/Syllorbit"
  [ -d "$DATA" ]; check "app data folder created" $?
  if [ -d "$DATA" ]; then
    find "$DATA" -maxdepth 2 -type f \( -iname "*diagnostic*" -o -iname "*.log" -o -iname "*.jsonl" \) 2>/dev/null | while read -r file; do
      echo "--- $file"; tail -40 "$file"
    done
  fi
  kill "$APP_PID" 2>/dev/null
fi
echo
echo "Smoke test: $pass passed, $fail failed, $unavailable unavailable on this Mac"
[ "$fail" = "0" ]
