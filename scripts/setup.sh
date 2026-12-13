#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."

echo "==> auto-survey one-click setup (macOS/Linux)"
echo

# 1. Node check
if ! command -v node >/dev/null 2>&1; then
  echo "[1/3] Node.js not found. Installing via Homebrew ..."
  if ! command -v brew >/dev/null 2>&1; then
    echo "  Homebrew not found. Install Node >=16 manually: https://nodejs.cn/"
    exit 1
  fi
  brew install node
fi
NODE_MAJOR=$(node -e 'console.log(process.versions.node.split(".")[0])')
if [ "$NODE_MAJOR" -lt 16 ]; then
  echo "  Node too old (need >= 16). Upgrade: https://nodejs.cn/"
  exit 1
fi
echo "[1/3] Node: $(node -v)  OK"

node scripts/setup.js
echo
echo "==> Done. Run: npm start"
