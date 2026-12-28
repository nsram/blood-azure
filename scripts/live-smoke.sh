#!/usr/bin/env bash
# Builds and executes the blood-azure Phase 5 live smoke runner, capturing
# sanitized request/response evidence under conformance/live/evidence/.
# Never logs tokens, Authorization headers, or client secrets.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=scripts/live-common.sh
source "${SCRIPT_DIR}/live-common.sh"

require_live_opt_in
SUB_ID="$(require_allowlisted_subscription)"
RG="${BLOOD_AZURE_TEST_RG:-}"
require_safe_rg_name "$RG"

LOCATION="${BLOOD_AZURE_LOCATION:-eastus}"
require_single_region "$LOCATION"

if [[ -n "${BLOOD_AZURE_TEST_LRO_RG:-}" ]]; then
    require_safe_rg_name "$BLOOD_AZURE_TEST_LRO_RG"
fi

STORAGE_ACCOUNT="${BLOOD_AZURE_STORAGE_ACCOUNT:-}"
KEYVAULT_NAME="${BLOOD_AZURE_KEYVAULT_NAME:-}"
if [[ -z "$STORAGE_ACCOUNT" || -z "$KEYVAULT_NAME" ]]; then
    die "BLOOD_AZURE_STORAGE_ACCOUNT and BLOOD_AZURE_KEYVAULT_NAME must be set (see live-provision.sh output)."
fi

export BLOOD_AZURE_BLOB_ENDPOINT="${BLOOD_AZURE_BLOB_ENDPOINT:-https://${STORAGE_ACCOUNT}.blob.core.windows.net}"
export BLOOD_AZURE_QUEUE_ENDPOINT="${BLOOD_AZURE_QUEUE_ENDPOINT:-https://${STORAGE_ACCOUNT}.queue.core.windows.net}"
export BLOOD_AZURE_KEYVAULT_ENDPOINT="${BLOOD_AZURE_KEYVAULT_ENDPOINT:-https://${KEYVAULT_NAME}.vault.azure.net}"
export BLOOD_AZURE_LOCATION="$LOCATION"

BLOOD_BIN="${BLOOD_BIN:-${HOME}/.blood/bin/blood}"
if [[ ! -x "$BLOOD_BIN" ]]; then
    BLOOD_BIN="$(command -v blood || true)"
fi
if [[ -z "$BLOOD_BIN" ]]; then
    die "blood compiler not found (set BLOOD_BIN or add ~/.blood/bin to PATH)."
fi

EVIDENCE_DIR="${ROOT_DIR}/conformance/live/evidence"
mkdir -p "$EVIDENCE_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
EVIDENCE_FILE="${EVIDENCE_DIR}/live-smoke-${STAMP}.txt"

TMP_BIN="$(mktemp -t blood-azure-live-smoke.XXXXXX)"
trap 'rm -f "$TMP_BIN"' EXIT

echo "Building conformance/live/runner with ${BLOOD_BIN}..."
(cd "$ROOT_DIR" && "$BLOOD_BIN" build azure.conformance.live.main -o "$TMP_BIN")

echo "Running live smoke suite (capturing sanitized evidence to ${EVIDENCE_FILE})..."
set +e
{
    echo "# blood-azure Phase 5 Live Smoke Evidence"
    echo "timestamp_utc: ${STAMP}"
    echo "subscription_id: ${SUB_ID}"
    echo "resource_group: ${RG}"
    echo "location: ${LOCATION}"
    echo "blob_endpoint: ${BLOOD_AZURE_BLOB_ENDPOINT}"
    echo "queue_endpoint: ${BLOOD_AZURE_QUEUE_ENDPOINT}"
    echo "keyvault_endpoint: ${BLOOD_AZURE_KEYVAULT_ENDPOINT}"
    echo "---"
    "$TMP_BIN" 2>&1
} | redact_secrets | tee "$EVIDENCE_FILE"
RC=${PIPESTATUS[0]}
set -e

if [[ "$RC" -ne 0 ]]; then
    echo "LIVE SMOKE FAILED (exit code ${RC}). Evidence saved to ${EVIDENCE_FILE}." >&2
    exit "$RC"
fi

echo "LIVE SMOKE PASSED. Sanitized evidence saved to ${EVIDENCE_FILE}."
