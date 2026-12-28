#!/usr/bin/env bash
# Offline verification of Phase 4 live-test scripts (zero network calls, $0).
# Tests bash syntax, safety guard refusals, and end-to-end execution against a stub az CLI.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

PASS=0
fail() {
    echo "FAIL: $*" >&2
    exit 1
}
pass() {
    PASS=$((PASS + 1))
    echo "[PASS ${PASS}] $*"
}

# 1. Syntax check all shell scripts
for f in "${SCRIPT_DIR}"/*.sh; do
    bash -n "$f" || fail "bash -n failed on $f"
done
pass "bash -n syntax check passed for all scripts/*.sh"

# Create isolated temp directory with a stub 'az' CLI (zero network calls)
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

STUB_BIN="${TMP_DIR}/bin"
STUB_STATE="${TMP_DIR}/state"
STUB_LOG="${TMP_DIR}/az.log"
mkdir -p "$STUB_BIN" "$STUB_STATE"
: > "$STUB_LOG"

cat > "${STUB_BIN}/az" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
STATE_DIR="${STUB_AZ_STATE:?}"
LOG_FILE="${STUB_AZ_LOG:?}"
echo "az $*" >> "$LOG_FILE"

case "$1 ${2:-}" in
    "account show")
        echo "11111111-2222-3333-4444-555555555555"
        ;;
    "group create")
        rg=""
        while [[ $# -gt 0 ]]; do
            if [[ "$1" == "--name" ]]; then rg="$2"; shift 2; else shift; fi
        done
        touch "${STATE_DIR}/rg_${rg}"
        ;;
    "group exists")
        rg=""
        while [[ $# -gt 0 ]]; do
            if [[ "$1" == "--name" ]]; then rg="$2"; shift 2; else shift; fi
        done
        if [[ -f "${STATE_DIR}/rg_${rg}" ]]; then echo "true"; else echo "false"; fi
        ;;
    "group delete")
        rg=""
        while [[ $# -gt 0 ]]; do
            if [[ "$1" == "--name" ]]; then rg="$2"; shift 2; else shift; fi
        done
        rm -f "${STATE_DIR}/rg_${rg}" "${STATE_DIR}/tagged"
        ;;
    "group list")
        for f in "${STATE_DIR}"/rg_*; do
            [[ -e "$f" ]] || continue
            basename "$f" | sed 's/^rg_//'
        done
        ;;
    "storage account")
        touch "${STATE_DIR}/tagged"
        ;;
    "keyvault create")
        touch "${STATE_DIR}/tagged"
        ;;
    "keyvault list-deleted")
        if [[ -f "${STATE_DIR}/deleted_kv" ]]; then cat "${STATE_DIR}/deleted_kv"; fi
        ;;
    "resource list")
        if [[ -f "${STATE_DIR}/tagged" ]]; then echo "/subscriptions/11111111-2222-3333-4444-555555555555/resourceGroups/rg-blood-azure-test-dryrun/providers/Microsoft.Storage/storageAccounts/stbloodazdryrun"; fi
        ;;
    "ad signed-in-user")
        echo "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        ;;
    "ad sp")
        ;;
    "role assignment")
        if [[ "${3:-}" == "list" ]]; then
            echo ""
        fi
        ;;
    *)
        echo "Unexpected stub az call: $*" >&2
        exit 99
        ;;
esac
EOF
chmod +x "${STUB_BIN}/az"

export PATH="${STUB_BIN}:${PATH}"
export STUB_AZ_STATE="${STUB_STATE}"
export STUB_AZ_LOG="${STUB_LOG}"

VALID_SUB="11111111-2222-3333-4444-555555555555"
VALID_RG="rg-blood-azure-test-dryrun"

# 2. Refuse when BLOOD_AZURE_LIVE_TESTS is unset or 0
for script in live-provision.sh live-smoke.sh live-cleanup.sh live-inventory.sh; do
    if BLOOD_AZURE_LIVE_TESTS=0 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" "${SCRIPT_DIR}/${script}" >/dev/null 2>&1; then
        fail "${script} should refuse BLOOD_AZURE_LIVE_TESTS=0"
    fi
    if env -u BLOOD_AZURE_LIVE_TESTS BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" "${SCRIPT_DIR}/${script}" >/dev/null 2>&1; then
        fail "${script} should refuse unset BLOOD_AZURE_LIVE_TESTS"
    fi
done
pass "All 4 live scripts refuse to run when BLOOD_AZURE_LIVE_TESTS is unset or 0"

# 3. Refuse forbidden Storage SKUs
for bad_sku in Premium_LRS Standard_GRS Standard_ZRS Premium_ZRS; do
    if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_STORAGE_SKU="$bad_sku" "${SCRIPT_DIR}/live-provision.sh" --dry-run >/dev/null 2>&1; then
        fail "live-provision.sh should refuse Storage SKU $bad_sku"
    fi
done
pass "live-provision.sh refuses non-allowlisted Storage SKUs (Premium_LRS, Standard_GRS, Standard_ZRS, Premium_ZRS)"

# 4. Refuse forbidden Key Vault SKUs
for bad_kv in premium managed-hsm Premium; do
    if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_KEYVAULT_SKU="$bad_kv" "${SCRIPT_DIR}/live-provision.sh" --dry-run >/dev/null 2>&1; then
        fail "live-provision.sh should refuse Key Vault SKU $bad_kv"
    fi
done
pass "live-provision.sh refuses non-allowlisted Key Vault SKUs (premium, managed-hsm)"

# 5. Refuse mismatched subscription ID
if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="99999999-9999-9999-9999-999999999999" BLOOD_AZURE_TEST_RG="$VALID_RG" "${SCRIPT_DIR}/live-provision.sh" --dry-run >/dev/null 2>&1; then
    fail "live-provision.sh should refuse mismatched subscription ID"
fi
pass "live-provision.sh refuses mismatched subscription ID"

# 6. Refuse unsafe resource group names
for bad_rg in prod-rg default rg-blood-azure my-rg "rg-blood-azure-test-UPPER"; do
    if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$bad_rg" "${SCRIPT_DIR}/live-provision.sh" --dry-run >/dev/null 2>&1; then
        fail "live-provision.sh should refuse unsafe RG name '$bad_rg'"
    fi
    if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$bad_rg" "${SCRIPT_DIR}/live-cleanup.sh" >/dev/null 2>&1; then
        fail "live-cleanup.sh should refuse unsafe RG name '$bad_rg'"
    fi
done
pass "live-provision.sh and live-cleanup.sh refuse unsafe resource group names"

# 7. Refuse multi-region locations
for bad_loc in "eastus,westus" "eastus westus" "East US"; do
    if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_LOCATION="$bad_loc" "${SCRIPT_DIR}/live-provision.sh" --dry-run >/dev/null 2>&1; then
        fail "live-provision.sh should refuse location '$bad_loc'"
    fi
done
pass "live-provision.sh enforces single-region policy"

# 8. Dry-run mode prints planned commands without mutating stub state
DRY_OUT="$(BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_LOCATION="eastus" "${SCRIPT_DIR}/live-provision.sh" --dry-run)"
grep -q "\[dry-run\] az group create" <<< "$DRY_OUT" || fail "dry-run missing group create"
grep -q "\--sku Standard_LRS" <<< "$DRY_OUT" || fail "dry-run missing Standard_LRS"
grep -q "\--enable-rbac-authorization true" <<< "$DRY_OUT" || fail "dry-run missing RBAC keyvault flag"
[[ ! -f "${STUB_STATE}/rg_${VALID_RG}" ]] || fail "dry-run mutated stub state"
pass "live-provision.sh --dry-run prints expected commands without mutating state"

# 9. End-to-end stub az lifecycle: provision -> inventory (detects resources) -> cleanup (deletes + verifies clean)
: > "$STUB_LOG"
BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_LOCATION="eastus" BLOOD_AZURE_STORAGE_ACCOUNT="stbloodazdryrun" BLOOD_AZURE_KEYVAULT_NAME="kv-bloodaz-dryrun" "${SCRIPT_DIR}/live-provision.sh" >/dev/null

grep -q "az group create --name ${VALID_RG}" "$STUB_LOG" || fail "missing group create in stub log"
grep -q "project=blood-azure" "$STUB_LOG" || fail "missing project=blood-azure tag"
grep -q "purpose=v0.1.0-live-validation" "$STUB_LOG" || fail "missing purpose tag"
grep -q "expiry=" "$STUB_LOG" || fail "missing expiry tag"
grep -q "Storage Blob Data Contributor" "$STUB_LOG" || fail "missing Storage Blob Data Contributor role"
grep -q "Storage Queue Data Contributor" "$STUB_LOG" || fail "missing Storage Queue Data Contributor role"
grep -q "Key Vault Secrets Officer" "$STUB_LOG" || fail "missing Key Vault Secrets Officer role"
pass "live-provision.sh executed full tagged + RBAC provisioning sequence against stub az"

# Inventory must fail (non-zero) while resources exist
if BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" "${SCRIPT_DIR}/live-inventory.sh" >/dev/null 2>&1; then
    fail "live-inventory.sh should exit non-zero when test resources exist"
fi
pass "live-inventory.sh detects lingering resources and exits non-zero"

# Cleanup must delete RG and pass internal inventory check
BLOOD_AZURE_LIVE_TESTS=1 BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID="$VALID_SUB" BLOOD_AZURE_TEST_RG="$VALID_RG" BLOOD_AZURE_LOCATION="eastus" "${SCRIPT_DIR}/live-cleanup.sh" >/dev/null
grep -q "az group delete --name ${VALID_RG} --yes" "$STUB_LOG" || fail "missing group delete in stub log"
pass "live-cleanup.sh deleted test RG and verified zero lingering resources via live-inventory.sh"

# 10. Secret redaction helper check
# shellcheck source=scripts/live-common.sh
source "${SCRIPT_DIR}/live-common.sh"
REDACTED="$(printf 'Authorization: Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIz\nclient_secret=super-secret-value\n' | redact_secrets)"
if grep -q "eyJhbGci" <<< "$REDACTED" || grep -q "super-secret-value" <<< "$REDACTED"; then
    fail "redact_secrets failed to redact token or client_secret"
fi
pass "redact_secrets strips Bearer tokens, JWTs, and client_secret values"

echo "ALL ${PASS} PHASE 4 LIVE-SCRIPT DRY-RUN CHECKS PASSED."
