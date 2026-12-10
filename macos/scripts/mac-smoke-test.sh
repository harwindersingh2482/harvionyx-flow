#!/bin/bash
# A quick check on a real Mac after the build: does the key helper notice
# Right Option, and does the packaged app start with its floating bar?
# Results are printed; screenshots go to the smoke folder.
set -u
cd "$(dirname "$0")/.."
HELPER="native/mac/HarvionyxKeyHelper"
OUT="smoke"
rm -rf "$OUT" && mkdir -p "$OUT"
pass=0; fail=0
check() { if [ "$2" = "0" ]; then echo "PASS $1"; pass=$((pass + 1)); else echo "FAIL $1"; fail=$((fail + 1)); fi; }

echo "== Key helper on its own"
"$HELPER" > "$OUT/helper.log" 2> "$OUT/helper.err" &
HELPER_PID=$!
sleep 2
"$HELPER" --simulate-hold; echo "simulate exit $?"
sleep 1
kill "$HELPER_PID" 2>/dev/null
wait "$HELPER_PID" 2>/dev/null; echo "helper exit $?"
echo "--- helper output"; cat "$OUT/helper.log"; echo "--- helper errors"; cat "$OUT/helper.err"
grep -q '"ready"' "$OUT/helper.log"; check "watcher started" $?
grep -q '"down"' "$OUT/helper.log"; check "Right Option press seen" $?
grep -q '"held"' "$OUT/helper.log"; check "hold heartbeat seen" $?
grep -q '"up"' "$OUT/helper.log"; check "Right Option release seen" $?
"$HELPER" --foreground; check "app in front readable" $?
"$HELPER" --field; check "focused field readable" $?
"$HELPER" --audio-check; check "system sound readable" $?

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
  screencapture -x "$OUT/desktop.png" 2>/dev/null
  "$HELPER" --simulate-hold
  sleep 2
  screencapture -x "$OUT/after-hold.png" 2>/dev/null
  echo "== Bar over a full-screen app"
  open -a Safari; sleep 5
  osascript -e 'tell application "Safari" to activate' -e 'delay 1' -e 'tell application "System Events" to tell process "Safari" to set value of attribute "AXFullScreen" of window 1 to true' 2>&1 \
    || osascript -e 'tell application "System Events" to keystroke "f" using {control down, command down}' 2>&1
  sleep 6
  osascript -e 'tell application "System Events" to tell process "Safari" to get value of attribute "AXFullScreen" of window 1' 2>&1
  screencapture -x "$OUT/fullscreen.png" 2>/dev/null
  echo "--- app output (last lines)"; tail -30 "$OUT/app.log"
  echo "--- app data"
  find "$HOME/Library/Application Support" -maxdepth 2 -iname "*harvionyx*" 2>/dev/null
  DATA="$(find "$HOME/Library/Application Support" -maxdepth 1 -iname "*harvionyx*" 2>/dev/null | head -1)"
  if [ -n "$DATA" ]; then
    find "$DATA" -maxdepth 2 -type f \( -iname "*diagnostic*" -o -iname "*.log" -o -iname "*.jsonl" \) 2>/dev/null | while read -r file; do
      echo "--- $file"; tail -40 "$file"
    done
  fi
  kill "$APP_PID" 2>/dev/null
fi
echo
echo "Smoke test: $pass passed, $fail failed"
exit 0
