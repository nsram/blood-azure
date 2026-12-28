# Live Azure Validation Runbook (Phase 5)

This directory contains the allowlists, environment template, and compiled Blood smoke runner for Phase 5 live Azure validation. Every live script refuses to run unless `BLOOD_AZURE_LIVE_TESTS=1` is set explicitly, the active Azure CLI subscription matches `BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID`, and the target resource group starts with `rg-blood-azure-test-`.

No live Azure calls run during offline testing or CI.

## Prerequisites

1. Activate a dedicated Azure Free Account ($200 credit for 30 days with the spending limit retained). Do not upgrade to Pay-As-You-Go.
2. In the Azure portal, configure Cost Management budget alerts at $5 and $10 on the trial subscription. Budget alerts are notifications rather than hard caps, and billing data can lag by hours.
3. Install Azure CLI (`az`) locally and sign in:
   ```bash
   az login
   az account show --query "{id:id, name:name, tenantId:tenantId}" -o table
   ```
4. Confirm `blood 0.0.24`, Clang 16+, and `libcurl` development headers are installed locally.

## Step 1: Configure Local Environment

Copy the template to a gitignored local env file and fill in your trial subscription ID and unique resource names:

```bash
cp conformance/live/env.example conformance/live/.env
```

Edit `conformance/live/.env`:
* Set `BLOOD_AZURE_LIVE_TESTS=1`.
* Set `BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID` to the exact GUID returned by `az account show --query id -o tsv`.
* Set `BLOOD_AZURE_TEST_RG` to a name starting with `rg-blood-azure-test-` (for example `rg-blood-azure-test-v010`).
* Keep `BLOOD_AZURE_LOCATION` as a single region (default `eastus`).
* Keep `BLOOD_AZURE_STORAGE_SKU=Standard_LRS` and `BLOOD_AZURE_KEYVAULT_SKU=standard`.
* Optionally set `BLOOD_AZURE_TEST_LRO_RG=rg-blood-azure-test-lro-001` to include ARM LRO create and delete polling.

Load the file in your shell:

```bash
set -a
source conformance/live/.env
set +a
```

## Step 2: Dry-Run and Provision Minimal Test Resources

Preview the exact Azure CLI commands without creating anything:

```bash
./scripts/live-provision.sh --dry-run
```

Provision the tagged resource group, `Standard_LRS` StorageV2 account (HTTPS only, public blob access disabled, TLS 1.2 minimum), `standard` RBAC Key Vault (7-day soft-delete retention), and RG-scoped data-plane RBAC roles:

```bash
./scripts/live-provision.sh
```

Wait 60 to 120 seconds for Azure RBAC role assignments to propagate before running the smoke binary.

## Step 3: Run the Compiled Blood Live Smoke Suite

```bash
./scripts/live-smoke.sh
```

The script builds `conformance/live/runner`, runs the 6-step validation sequence (AzureCliCredential across ARM/Storage/Key Vault scopes, ARM Resource Groups + optional LRO, Blob CRUD + binary round-trip + 404, Queue CRUD + message lifecycle + 404, Key Vault Secrets CRUD + 404, and optional ClientSecretCredential), pipes output through `redact_secrets`, and writes sanitized evidence to `conformance/live/evidence/live-smoke-<UTC>.txt`.

Never commit files under `conformance/live/evidence/` without reviewing them first; the directory is gitignored by default.

## Step 4: Clean Up and Verify Zero Lingering Resources

Delete the test resource group, remove RG-scoped role assignments, check for soft-deleted Key Vaults, and run the subscription inventory audit:

```bash
./scripts/live-cleanup.sh
```

If `live-cleanup.sh` reports a soft-deleted Key Vault, purge it explicitly if you want immediate name release and zero retained recovery state:

```bash
az keyvault purge --name "<vault-name>" --location "${BLOOD_AZURE_LOCATION:-eastus}"
```

Run the inventory check one final time to confirm exit code 0:

```bash
./scripts/live-inventory.sh
```
