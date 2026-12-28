#!/usr/bin/env bash
# Deletes the blood-azure test resource group and verifies cleanup via live-inventory.sh.
# Strictly refuses to delete any resource group not matching rg-blood-azure-test-*.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/live-common.sh
source "${SCRIPT_DIR}/live-common.sh"

require_live_opt_in
SUB_ID="$(require_allowlisted_subscription)"
RG="${BLOOD_AZURE_TEST_RG:-}"
require_safe_rg_name "$RG"

if [[ -n "${BLOOD_AZURE_TEST_LRO_RG:-}" ]]; then
    require_safe_rg_name "$BLOOD_AZURE_TEST_LRO_RG"
fi

RG_SCOPE="/subscriptions/${SUB_ID}/resourceGroups/${RG}"

echo "=== blood-azure Phase 5 Cleanup ==="
echo "Subscription : ${SUB_ID}"
echo "ResourceGroup: ${RG}"

# Remove RG-scoped role assignments created during the test session (best effort).
ASSIGNMENT_IDS="$(az role assignment list --scope "$RG_SCOPE" --query "[].id" -o tsv 2>/dev/null | tr -d '\r' || true)"
if [[ -n "$ASSIGNMENT_IDS" ]]; then
    for aid in $ASSIGNMENT_IDS; do
        az role assignment delete --ids "$aid" --output none || true
    done
fi

# Delete primary test RG and wait for completion.
if [[ "$(az group exists --name "$RG" -o tsv | tr -d '\r\n')" == "true" ]]; then
    echo "Deleting resource group '$RG' (waiting for completion)..."
    az group delete --name "$RG" --yes --output none
else
    echo "Resource group '$RG' does not exist."
fi

# Delete optional LRO test RG if present.
if [[ -n "${BLOOD_AZURE_TEST_LRO_RG:-}" ]]; then
    if [[ "$(az group exists --name "$BLOOD_AZURE_TEST_LRO_RG" -o tsv | tr -d '\r\n')" == "true" ]]; then
        echo "Deleting LRO test resource group '$BLOOD_AZURE_TEST_LRO_RG'..."
        az group delete --name "$BLOOD_AZURE_TEST_LRO_RG" --yes --output none
    fi
fi

# Check for soft-deleted Key Vaults and print purge guidance.
DELETED_KVS="$(az keyvault list-deleted --query "[?starts_with(name, 'kv-bloodaz')].name" -o tsv 2>/dev/null | tr -d '\r' || true)"
if [[ -n "$DELETED_KVS" ]]; then
    echo "NOTE: Soft-deleted Key Vault(s) detected:"
    for kv in $DELETED_KVS; do
        echo "  az keyvault purge --name '$kv' --location '${BLOOD_AZURE_LOCATION:-eastus}'"
    done
fi

# Verify deletion via live-inventory.sh rather than assuming it succeeded.
echo "Running post-cleanup inventory verification..."
"${SCRIPT_DIR}/live-inventory.sh"
