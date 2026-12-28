#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BIN="/tmp/blood-azure-diff-runner"
trap 'rm -f "$BIN"' EXIT

blood build conformance/differential/runner -o "$BIN"
node conformance/differential/compare.mjs "$BIN"
