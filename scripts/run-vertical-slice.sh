#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BIN="/tmp/blood-azure-vertical-slice"
blood build examples/resource_groups_vertical_slice -o "$BIN"

python3 - "$BIN" <<'PY'
import json, subprocess, sys, urllib.request

bin_path = sys.argv[1]
srv = subprocess.Popen(
    [sys.executable, "conformance/mock_server.py", "0"],
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True,
)
try:
    ready = srv.stdout.readline().strip()
    if not ready.startswith("READY "):
        raise RuntimeError(f"Mock server failed to start: {ready!r}")
    base_url = ready.split(" ", 1)[1]

    run = subprocess.run([bin_path, base_url], text=True, capture_output=True)
    sys.stdout.write(run.stdout)
    if run.stderr:
        sys.stderr.write(run.stderr)
    if run.returncode != 0:
        sys.exit(run.returncode)

    with urllib.request.urlopen(f"{base_url}/__stats", timeout=3) as resp:
        stats = json.loads(resp.read().decode("utf-8"))
    print(f"mock_server stats: {json.dumps(stats)}")
    assert stats["token_hits"] == 1, f"expected 1 cached token fetch, got {stats['token_hits']}"
    assert stats["retry_429_hits"] == 1, f"expected 1 transient 429 retry, got {stats['retry_429_hits']}"
    assert stats["arm_hits"] == 9, f"expected 9 ARM requests, got {stats['arm_hits']}"
    print("vertical_slice harness: STATS VERIFIED (token cached across all 9 ARM calls)")
finally:
    srv.terminate()
    try:
        srv.wait(timeout=3)
    except subprocess.TimeoutExpired:
        srv.kill()
PY

rm -f "$BIN"
