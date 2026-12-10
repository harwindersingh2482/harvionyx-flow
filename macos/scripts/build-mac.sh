#!/bin/bash
# Builds Syllorbit for macOS and makes the DMG. Run this ON A MAC:
#
#   bash scripts/build-mac.sh
#
# The DMG lands in the release folder. It is built for the kind of Mac you run
# it on: Apple Silicon (M1 and newer) gives an arm64 DMG, an Intel Mac gives x64.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script only works on macOS. A DMG cannot be made on Windows." >&2
  exit 1
fi
for tool in node npm swiftc sips iconutil codesign; do
  if ! command -v "$tool" >/dev/null; then
    echo "Missing: $tool. See MAC-SETUP-GUIDE.md, section 'Build it yourself'." >&2
    exit 1
  fi
done

case "$(uname -m)" in
  arm64) ARCH=arm64 ;;
  *) ARCH=x64 ;;
esac
echo "== Building for $ARCH"

echo "== 1/5 App packages"
npm ci || npm install

echo "== 2/5 Keyboard helper"
bash scripts/build-mac-helper.sh

echo "== 3/5 Speech worker (a few minutes)"
bash scripts/build-mac-worker.sh

echo "== 4/5 App icon and screens"
ICONSET="build/icon.iconset"
rm -rf "$ICONSET" && mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" build/icon.png --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" build/icon.png --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o build/icon.icns
rm -rf "$ICONSET"
test -s electron/update-public.pem || { echo "Missing Syllorbit public update key"; exit 1; }
npm run build

echo "== 5/5 App and DMG"
export CSC_IDENTITY_AUTO_DISCOVERY=false
npx electron-builder --mac dmg "--$ARCH" --config electron-builder.mac.yml --publish never

echo
echo "Done. Your DMG:"
ls -1 release/*.dmg
