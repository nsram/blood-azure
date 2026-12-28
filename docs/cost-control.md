# Azure Cost Controls

Phases 0 through 4 of `blood-azure` are strictly $0 local-first. Phase 5 live validation is designed to run within the Azure Free Account ($200 credit for 30 days, spending limit retained) with total estimated consumption well under $1 per test session and $0 out of pocket.

## Expected Consumption Per Smoke Session

All live smoke tests use tiny payloads (under 4 KB), a single region (`eastus`), and under 100 total requests per run, followed by immediate resource group deletion.

| Resource | Allowlisted SKU / Configuration | Estimated Session Usage | Estimated Credit Consumption |
| :--- | :--- | :--- | :--- |
| Resource Group | Single region (`eastus`), tagged | 1 primary RG (+ 1 optional LRO RG deleted in-run) | $0.00 |
| Storage Account (Blob + Queue) | `Standard_LRS`, `StorageV2`, HTTPS-only, no public blob access | < 1 MB stored for < 1 hour; < 50 transactions | < $0.01 |
| Key Vault | `standard`, RBAC-enabled, 7-day soft-delete retention | < 15 secret transactions; 0 HSM keys | < $0.01 |
| Entra ID / ARM API Calls | `AzureCliCredential` (+ optional test SP) | < 25 management-plane requests | $0.00 |
| Outbound Data Transfer | Tiny test payloads (< 100 KB total) | Well within free monthly egress tier | $0.00 |
| **Total per session** | | **Under 100 requests, < 1 hour lifetime** | **< $0.05 (well below $10 planning target)** |

## Enforced Allowlist and Guardrails

Every live script sources `scripts/live-common.sh` and checks `conformance/live/allowlist.json` rules before calling `az`:

* **Explicit opt-in:** `BLOOD_AZURE_LIVE_TESTS=1` is required in both shell scripts and the compiled Blood live smoke binary.
* **Subscription pinning:** `BLOOD_AZURE_ALLOWED_SUBSCRIPTION_ID` must match `az account show --query id -o tsv`.
* **Safe resource group scope:** `BLOOD_AZURE_TEST_RG` (and optional `BLOOD_AZURE_TEST_LRO_RG`) must match `^rg-blood-azure-test-[a-z0-9][a-z0-9-]{1,40}$`.
* **Single region only:** `BLOOD_AZURE_LOCATION` must be a single lowercase region identifier (default `eastus`).
* **Strict SKU allowlist:** Storage accounts allow only `Standard_LRS`. Key Vault allows only `standard`.
* **Mandatory tags:** Every created resource carries `project=blood-azure`, `purpose=v0.1.0-live-validation`, and `expiry=<YYYY-MM-DD>` (capped at 7 days ahead).

## Forbidden Resources and SKUs for v0.1.0

The following are explicitly forbidden and rejected by the provisioning guardrails:

* Premium storage (`Premium_LRS`, `Premium_ZRS`) and geo-redundant storage (`Standard_GRS`, `Standard_GZRS`, `Standard_RAGRS`, `Standard_ZRS`)
* Key Vault `premium` (HSM-backed) and Managed HSM
* Virtual Machines, AKS clusters, GPUs, Azure SQL, Cosmos DB
* Private Endpoints, paid Microsoft Defender plans, Log Analytics workspaces

## Post-Session Cleanup Checklist

1. Run `./scripts/live-cleanup.sh` immediately after each test session.
2. Confirm `./scripts/live-inventory.sh` exits 0 with zero `rg-blood-azure-test-*` groups, zero `project=blood-azure` tagged resources, zero soft-deleted test Key Vaults, and zero `blood-azure-test-*` service principals.
3. If soft-deleted Key Vaults appear, run the printed `az keyvault purge` command and re-run `./scripts/live-inventory.sh`.
4. Verify in the Azure portal that the free-trial spending limit remains active and no unexpected charges appear.
