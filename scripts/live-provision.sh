#!/usr/bin/env bash
# Provisions minimal, tagged, allowlisted Azure test resources for blood-azure Phase 5.
# Strictly enforces BLOOD_AZURE_LIVE_TESTS=1, subscription allowlist, single region,
# Standard_LRS StorageV2, Standard RBAC Key Vault, and rg-blood-azure-test-* naming.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/live-common.sh
source "${SCRIPT_DIR}/live-common.sh"

DRY_RUN=0
for arg in "$@"; do
    case "$arg" in
        --dry-run) DRY_RUN=1 ;;
        -h|--help)
            echo "Usage: $0 [--dry-run]"
            echo "Required env: BLOOD_AZURE_LIVE_TESTS=1, BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID, BLOOD_AZURE_TEST_RG"
            exit 0
            ;;
        *) die "Unknown argument: $arg" ;;
    esac
done

require_live_opt_in
SUB_ID="$(require_allowlisted_subscription)"
RG="${BLOOD_AZURE_TEST_RG:-}"
require_safe_rg_name "$RG"

LOCATION="${BLOOD_AZURE_LOCATION:-eastus}"
require_single_region "$LOCATION"

STORAGE_SKU="${BLOOD_AZURE_STORAGE_SKU:-Standard_LRS}"
require_allowlisted_storage_sku "$STORAGE_SKU"

KV_SKU="${BLOOD_AZURE_KEYVAULT_SKU:-standard}"
require_allowlisted_keyvault_sku "$KV_SKU"

EXPIRY="$(resolve_expiry_date)"

SUFFIX="$(printf '%s' "${SUB_ID}-${RG}" | tr '[:upper:]' '[:lower:]' | cksum | awk '{printf "%06d", $1 % 1000000}')"
STORAGE_ACCOUNT="${BLOOD_AZURE_STORAGE_ACCOUNT:-stbloodaz${SUFFIX}}"
KEYVAULT_NAME="${BLOOD_AZURE_KEYVAULT_NAME:-kv-bloodaz-${SUFFIX}}"

if [[ ! "$STORAGE_ACCOUNT" =~ ^[a-z0-9]{3,24}$ ]]; then
    die "Invalid BLOOD_AZURE_STORAGE_ACCOUNT '$STORAGE_ACCOUNT'. Must be 3-24 lowercase alphanumeric chars."
fi
if [[ ! "$KEYVAULT_NAME" =~ ^[a-zA-Z][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]$ ]]; then
    die "Invalid BLOOD_AZURE_KEYVAULT_NAME '$KEYVAULT_NAME'. Must be 3-24 alphanumeric/hyphen chars starting with a letter."
fi

TAGS=("project=blood-azure" "purpose=v0.1.0-live-validation" "expiry=${EXPIRY}")
RG_SCOPE="/subscriptions/${SUB_ID}/resourceGroups/${RG}"

run_az() {
    if [[ "$DRY_RUN" == "1" ]]; then
        echo "[dry-run] az $*"
    else
        az "$@"
    fi
}

echo "=== blood-azure Phase 5 Provisioning ==="
echo "Subscription : ${SUB_ID}"
echo "ResourceGroup: ${RG}"
echo "Location     : ${LOCATION}"
echo "Storage      : ${STORAGE_ACCOUNT} (SKU=${STORAGE_SKU}, Kind=StorageV2, HTTPS-only, no public blob access)"
echo "Key Vault    : ${KEYVAULT_NAME} (SKU=${KV_SKU}, RBAC-enabled, retention=7d)"
echo "Tags         : ${TAGS[*]}"
echo "Dry run      : ${DRY_RUN}"

run_az group create     --name "$RG"     --location "$LOCATION"     --tags "${TAGS[@]}"     --output none

run_az storage account create     --name "$STORAGE_ACCOUNT"     --resource-group "$RG"     --location "$LOCATION"     --sku "$STORAGE_SKU"     --kind StorageV2     --https-only true     --allow-blob-public-access false     --min-tls-version TLS1_2     --tags "${TAGS[@]}"     --output none

run_az keyvault create     --name "$KEYVAULT_NAME"     --resource-group "$RG"     --location "$LOCATION"     --sku "$KV_SKU"     --enable-rbac-authorization true     --retention-days 7     --tags "${TAGS[@]}"     --output none

ASSIGNEE_ID="$(az ad signed-in-user show --query id -o tsv 2>/dev/null | tr -d '\r\n' || true)"
if [[ -n "$ASSIGNEE_ID" ]]; then
    for role in "Storage Blob Data Contributor" "Storage Queue Data Contributor" "Key Vault Secrets Officer"; do
        run_az role assignment create             --assignee-object-id "$ASSIGNEE_ID"             --assignee-principal-type User             --role "$role"             --scope "$RG_SCOPE"             --output none
    done
else
    echo "NOTE: Could not resolve signed-in user object ID; assign RG-scoped data-plane roles manually if needed." >&2
fi

echo ""
echo "Provisioning complete (sanitized coordinates):"
echo "  BLOOD_AZURE_TEST_RG=${RG}"
echo "  BLOOD_AZURE_LOCATION=${LOCATION}"
echo "  BLOOD_AZURE_STORAGE_ACCOUNT=${STORAGE_ACCOUNT}"
echo "  BLOOD_AZURE_BLOB_ENDPOINT=https://${STORAGE_ACCOUNT}.blob.core.windows.net"
echo "  BLOOD_AZURE_QUEUE_ENDPOINT=https://${STORAGE_ACCOUNT}.queue.core.windows.net"
echo "  BLOOD_AZURE_KEYVAULT_NAME=${KEYVAULT_NAME}"
echo "  BLOOD_AZURE_KEYVAULT_ENDPOINT=https://${KEYVAULT_NAME}.vault.azure.net"
