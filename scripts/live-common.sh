#!/usr/bin/env bash
# Shared strict safety guards for blood-azure live Azure scripts.
# Sourced by live-provision.sh, live-smoke.sh, live-cleanup.sh, and live-inventory.sh.

set -euo pipefail

# Redact tokens, JWTs, Authorization headers, and client secrets from text streams.
redact_secrets() {
    sed -E         -e 's/(Authorization:[[:space:]]*Bearer[[:space:]]+)[^[:space:]]+/\1<REDACTED>/Ig'         -e 's/(Bearer[[:space:]]+)[A-Za-z0-9._~+/-]+=*/\1<REDACTED>/Ig'         -e 's/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/<REDACTED_JWT>/g'         -e 's/("accessToken"[[:space:]]*:[[:space:]]*")[^"]+"/\1<REDACTED>"/g'         -e 's/("access_token"[[:space:]]*:[[:space:]]*")[^"]+"/\1<REDACTED>"/g'         -e 's/("client_secret"[[:space:]]*:[[:space:]]*")[^"]+"/\1<REDACTED>"/g'         -e 's/(client_secret=)[^&[:space:]]+/\1<REDACTED>/g'
}

die() {
    echo "ERROR: $*" >&2
    exit 1
}

require_live_opt_in() {
    if [[ "${BLOOD_AZURE_LIVE_TESTS:-}" != "1" ]]; then
        die "Refusing to run live Azure operation: set BLOOD_AZURE_LIVE_TESTS=1 to opt in explicitly."
    fi
}

require_safe_rg_name() {
    local rg="${1:-${BLOOD_AZURE_TEST_RG:-}}"
    if [[ -z "$rg" ]]; then
        die "BLOOD_AZURE_TEST_RG is required and must start with 'rg-blood-azure-test-'."
    fi
    if [[ ! "$rg" =~ ^rg-blood-azure-test-[a-z0-9][a-z0-9-]{1,40}$ ]]; then
        die "Unsafe resource group name '$rg'. Must match ^rg-blood-azure-test-[a-z0-9][a-z0-9-]{1,40}$."
    fi
}

require_single_region() {
    local loc="${1:-${BLOOD_AZURE_LOCATION:-eastus}}"
    if [[ ! "$loc" =~ ^[a-z][a-z0-9]{2,30}$ ]]; then
        die "Invalid or multi-region BLOOD_AZURE_LOCATION '$loc'. Use a single Azure region name (e.g. eastus)."
    fi
}

require_allowlisted_storage_sku() {
    local sku="${1:-${BLOOD_AZURE_STORAGE_SKU:-Standard_LRS}}"
    if [[ "$sku" != "Standard_LRS" ]]; then
        die "Forbidden Storage SKU '$sku'. Only 'Standard_LRS' is allowlisted for blood-azure v0.1.0."
    fi
}

require_allowlisted_keyvault_sku() {
    local sku="${1:-${BLOOD_AZURE_KEYVAULT_SKU:-standard}}"
    if [[ "$sku" != "standard" ]]; then
        die "Forbidden Key Vault SKU '$sku'. Only 'standard' is allowlisted for blood-azure v0.1.0."
    fi
}

resolve_expiry_date() {
    local expiry="${BLOOD_AZURE_EXPIRY_DATE:-}"
    if [[ -z "$expiry" ]]; then
        if date -u -d "+3 days" +%Y-%m-%d >/dev/null 2>&1; then
            expiry="$(date -u -d "+3 days" +%Y-%m-%d)"
        else
            expiry="$(date -u -v+3d +%Y-%m-%d)"
        fi
    fi
    if [[ ! "$expiry" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
        die "Invalid BLOOD_AZURE_EXPIRY_DATE '$expiry'. Expected YYYY-MM-DD."
    fi
    local today_epoch exp_epoch max_epoch
    today_epoch="$(date -u +%s)"
    if date -u -d "$expiry" +%s >/dev/null 2>&1; then
        exp_epoch="$(date -u -d "$expiry" +%s)"
    else
        exp_epoch="$(date -u -j -f %Y-%m-%d "$expiry" +%s)"
    fi
    max_epoch=$((today_epoch + 8 * 86400))
    if (( exp_epoch > max_epoch )); then
        die "BLOOD_AZURE_EXPIRY_DATE '$expiry' exceeds the 7-day maximum test retention policy."
    fi
    echo "$expiry"
}

require_az_cli() {
    if ! command -v az >/dev/null 2>&1; then
        die "Azure CLI ('az') not found on PATH. Install Azure CLI before running live Azure scripts."
    fi
}

require_allowlisted_subscription() {
    require_az_cli
    local expected="${BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID:-}"
    if [[ -z "$expected" ]]; then
        die "BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID is required before any live Azure action."
    fi
    local active
    active="$(az account show --query id -o tsv 2>/dev/null | tr -d '\r\n')"
    if [[ -z "$active" ]]; then
        die "Unable to read active Azure subscription via 'az account show'. Run 'az login' first."
    fi
    if [[ "$active" != "$expected" ]]; then
        die "Active Azure subscription '$active' does not match BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID '$expected'."
    fi
    echo "$active"
}
