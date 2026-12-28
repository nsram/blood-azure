# Changelog

All notable changes to `blood-azure` are documented in this file.

## [Unreleased] - v0.1.0-pre

### Phase 4 (Live-Test Preparation, Offline $0)
* Added machine-readable allowlist (`conformance/live/allowlist.json`) and local env template (`conformance/live/env.example`).
* Added guarded Azure CLI scripts: `scripts/live-common.sh`, `scripts/live-provision.sh` (with `--dry-run`), `scripts/live-smoke.sh`, `scripts/live-cleanup.sh`, and `scripts/live-inventory.sh`.
* Added compiled Blood live smoke runner (`conformance/live/runner/`) with in-binary `BLOOD_AZURE_LIVE_TESTS=1` and `rg-blood-azure-test-*` guards.
* Added offline dry-run and refusal test suite (`scripts/test-live-scripts-dryrun.sh`, 12/12 checks against stub `az`).
* Added `conformance/live/README.md`, `docs/cost-control.md`, `docs/limitations.md`, `LICENSE`, `NOTICE`, `README.md`, `ROADMAP.md`, `CHANGELOG.md`, and offline-only `.github/workflows/ci.yml`.

### Phase 3 (Offline Validation, $0)
* Added optional `ca_bundle_path` (`CURLOPT_CAINFO`) support to `azure.transport` while keeping TLS verification enabled.
* Built Distilled PR #4025 differential oracle harness (24/24 ops, 3/3 pagination flows, 4/4 error formats).
* Validated against official Microsoft REST API fixtures and fixed RFC 6454 default-port normalization in `azure.core.parse_origin`.
* Built live local Azurite 3.38.0 HTTPS + Basic OAuth integration suite (12/12 checks) and negative/security/ASan/UBSan test matrix.

### Phase 2 (Core Service Generation)
* Added zero-dependency XML codec, Storage XML error decoding, binary body helpers, and ARM LRO poller to `azure.core`.
* Generated all four P0 packages (`azure.resources`, `azure.storage.blob`, `azure.storage.queue`, `azure.keyvault.secrets`, 24 operations) and four runnable examples.

### Phase 1 (Minimal Runtime and Vertical Slice)
* Built minimal C11 `libcurl` FFI transport (`azure.transport`) with ASan/UBSan verification.
* Built `azure.identity` (`AzureCliCredential`, `ClientSecretCredential`, `StaticCredential`, per-scope `TokenCache`).
* Added bounded retries and exact-origin `nextLink` pagination to `azure.core` and verified the end-to-end local mock vertical slice.

### Phase 0 (Upstream Audit and Proof of Concept)
* Audited and pinned `blood-aws`, `distilled` PR #4025, `azure-rest-api-specs`, and Blood `0.0.24`.
* Built the standalone zero-dependency IR extractor and Blood `0.0.24` generator with offline wire conformance tests.
