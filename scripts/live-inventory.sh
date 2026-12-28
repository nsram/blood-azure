#!/usr/bin/env bash
# Audits the allowlisted subscription for any lingering blood-azure test resources,
# soft-deleted Key Vaults, or temporary service principals.
# Exits 0 only when zero lingering resources remain; exits 1 otherwise.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/live-common.sh
source "${SCRIPT_DIR}/live-common.sh"

require_live_opt_in
SUB_ID="$(require_allowlisted_subscription)"

echo "=== blood-azure Resource Inventory (subscription: ${SUB_ID}) ==="

FOUND=0

RGS="$(az group list --query "[?starts_with(name, 'rg-blood-azure-test-')].name" -o tsv | tr -d '\r')"
if [[ -n "$RGS" ]]; then
    echo "LINGERING RESOURCE GROUPS:"
    printf '  %s\n' $RGS
    FOUND=1
else
    echo "Resource groups (rg-blood-azure-test-*): none"
fi

TAGGED="$(az resource list --tag project=blood-azure --query "[].id" -o tsv | tr -d '\r')"
if [[ -n "$TAGGED" ]]; then
    echo "LINGERING TAGGED RESOURCES (project=blood-azure):"
    printf '  %s\n' $TAGGED
    FOUND=1
else
    echo "Tagged resources (project=blood-azure): none"
fi

DELETED_KVS="$(az keyvault list-deleted --query "[?starts_with(name, 'kv-bloodaz')].name" -o tsv 2>/dev/null | tr -d '\r' || true)"
if [[ -n "$DELETED_KVS" ]]; then
    echo "SOFT-DELETED KEY VAULTS (review purge/retention):"
    printf '  %s\n' $DELETED_KVS
    FOUND=1
else
    echo "Soft-deleted Key Vaults (kv-bloodaz*): none"
fi

SPS="$(az ad sp list --filter "startswith(displayName,'blood-azure-test-')" --query "[].appId" -o tsv 2>/dev/null | tr -d '\r' || true)"
if [[ -n "$SPS" ]]; then
    echo "TEMPORARY SERVICE PRINCIPALS (blood-azure-test-*):"
    printf '  %s\n' $SPS
    FOUND=1
else
    echo "Temporary service principals (blood-azure-test-*): none"
fi

if [[ "$FOUND" -ne 0 ]]; then
    echo "INVENTORY CHECK FAILED: lingering blood-azure resources or soft-deleted vaults found." >&2
    exit 1
fi

echo "INVENTORY CHECK PASSED: zero lingering blood-azure resources."
