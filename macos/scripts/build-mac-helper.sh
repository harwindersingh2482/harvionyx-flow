#!/bin/bash
# Compiles the small keyboard helper (hold key, paste, app in front).
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v swiftc >/dev/null; then
  echo "swiftc was not found. Install Apple's command line tools first:  xcode-select --install" >&2
  exit 1
fi
swiftc -O native/mac/HarvionyxKeyHelper.swift -o native/mac/HarvionyxKeyHelper
chmod +x native/mac/HarvionyxKeyHelper
echo "Built native/mac/HarvionyxKeyHelper"
