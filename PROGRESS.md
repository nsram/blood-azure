# blood-azure Progress Tracker

Last updated: December 26, 2026 (America/New_York)

## Current Status: Phase 4 COMPLETE (Ready for Phase 5 Owner Live Validation)

Phase 4 ("Azure live-test preparation") is complete and verified strictly $0 local-first. All 9 offline verification gates pass, all live-test scripts and the compiled Blood live smoke runner enforce `BLOOD_AZURE_LIVE_TESTS=1`, subscription pinning, SKU allowlists, and `rg-blood-azure-test-*` naming, and the repository is ready for Sriram's Phase 5 live Azure validation session. No Azure trial has been activated and zero cloud resources have been provisioned.

## Pinned Versions

* Blood: `0.0.24` (store vintage `#e480e909`)
* Clang: `19.1.7` (`x86_64-pc-linux-gnu`)
* libcurl: `8.14.1` (`libcurl4-openssl-dev` on Linux; system `libcurl` on macOS)
* Node.js: `v24.22.3` (zero npm dependencies)
* `blood-aws`: `f60fe8716f2603b4a8a150f33d2d993e54973024`
* `distilled` PR #4025: `cd951589d8b6c27a64d92b9e7cb2d8dc83332161`
* `azure-rest-api-specs`: `699b1cecd72ba8c3fb61586603b1225b0abfcb20`

## Completed Tasks (Phase 2)

1. **Core protocol additions (`azure/core/`, pure Blood `caps: []`):**
   * `azure/core/xml.blood`: zero-dependency XML escaping/unescaping (named + decimal/hex entities), BOM stripping, root validation, CDATA handling, `xml_tag_text`, `xml_tag_nonempty`, and `xml_all_blocks`.
   * `azure/core/error.blood`: added `ErrorKind.LongRunningOperation` and Azure Storage XML error decoding (`<Error><Code>...</Code><Message>...</Message></Error>` + `x-ms-error-code` header) alongside ARM/Key Vault JSON `CloudError`.
   * `azure/core/http.blood`: added `encode_path_segments` for multi-segment blob paths preserving `/` delimiters.
   * `azure/core/client.blood`: generalized `send_raw` and added `send_empty`, `send_bytes`, `send_xml`, and `send_head_exists` sharing the existing retry, token credential, and transport pipeline.
   * `azure/core/lro.blood`: ARM Long-Running Operation poller (`poll_lro`, `LroPollConfig`, `LroStatus`, `LroResult`) supporting `Azure-AsyncOperation`, `Operation-Location`, `Location`, `Retry-After`, `provisioningState`, exact-origin URL validation via `validate_next_link`, failure/cancellation reporting, and bounded `max_polls`.
2. **Compact IR extraction & deterministic generator (`specs/ir/` + `codegen/`):**
   * `codegen/extract-all-ir.mjs` extracts 4 versioned IRs from pinned `azure-rest-api-specs`:
     - `specs/ir/azure-resources.ir.json` (`2025-04-01`, 6 operations)
     - `specs/ir/azure-storage-blob.ir.json` (`2024-08-04`, 7 operations)
     - `specs/ir/azure-storage-queue.ir.json` (`2018-03-28`, 7 operations)
     - `specs/ir/azure-keyvault-secrets.ir.json` (`7.5`, 4 operations)
   * `codegen/generate-all.mjs` deterministically emits `{package,types,operations}.blood` for all four independent packages (`1,278` generated LOC total).
3. **Offline wire-level conformance tests (`conformance/`):**
   * Added `resources_p2_tests.blood`, `storage_blob_tests.blood`, `storage_queue_tests.blood`, and `keyvault_secrets_tests.blood` covering ARM CRUD/LRO/HEAD/pagination, binary blob upload/download with NUL bytes, Storage `NextMarker` pagination, Queue XML escaping and `popreceipt` query encoding, Key Vault optional versioned GET and `nextLink` pagination, and typed JSON/XML errors.
4. **Four runnable examples (`examples/`):**
   * `examples/list_resource_groups/`
   * `examples/blob_upload_download/`
   * `examples/queue_send_receive/`
   * `examples/keyvault_secret/`
   * Retained `examples/resource_groups_vertical_slice/` and `scripts/run-vertical-slice.sh`.

## Verification Results (Phase 2 Gate)

* `blood check`: `ok: check` (`248ms`)
* `blood lint`: `ok: 0 lint findings` (`124ms`)
* `blood test`: `37/37 passed, 0 failed, 0 refused` (`2701ms`)
* Independent package checks: `blood check` passed for `azure/resources`, `azure/storage/blob`, `azure/storage/queue`, and `azure/keyvault/secrets`
* Codegen determinism: two consecutive runs of `node codegen/extract-all-ir.mjs && node codegen/generate-all.mjs` produced identical SHA-256 (`c16d6c64a35e2f42143242c2d415541a277a3e36ca6087ffe148bfcae3015b53`) with zero `git diff`
* End-to-end local mock HTTP vertical slice (`./scripts/run-vertical-slice.sh`): `7/7` E2E checks passed (`token_hits: 1`, `arm_hits: 9`, `retry_429_hits: 1`)
* Metrics: `1,278` generated Blood LOC; `6,857` handwritten LOC (Blood, C, JS, Python, Shell); workspace size `425,107` bytes (`660K` on disk, excluding `.git` and `.upstream-cache`)

## Phase History

* **Phase 0 (COMPLETE):** Upstream audit, pinned commits and Blood `0.0.24`, single ARM PoC (`1b4d989`).
* **Phase 1 (COMPLETE):** Native `libcurl` C11 transport (ASan/UBSan clean), `azure.identity`, retries, `nextLink` validation, vertical slice (`b6fdbd7`).
* **Phase 2 (COMPLETE):** Protocol additions (`xml`, binary, `lro`), all 4 P0 service clients generated, 37/37 tests passing, 4 runnable examples.

## Next Steps (Phase 3: Offline Validation)

1. Run differential wire comparisons against Distilled PR #4025 and official Microsoft REST example fixtures.
2. Run live local emulator integration tests for `azure.storage.blob` and `azure.storage.queue` against Azurite (strictly $0 local-first).
3. Add negative/malformed payload, retry, and redaction conformance tests.

## Completed Tasks (Phase 3)

1. **Native transport custom CA bundle support (`azure/transport/`):**
   * Added optional `ca_bundle_path: Option<str>` to `TransportConfig` and `CURLOPT_CAINFO` support to `blood_azure_curl.{h,c}`, keeping `CURLOPT_SSL_VERIFYPEER=1` and `CURLOPT_SSL_VERIFYHOST=2` enabled by default and rejecting NUL bytes in CA paths.
   * Added `scripts/run-transport-asan.sh`; ASan/UBSan C suite passed 9/9 checks with `-Wall -Wextra -Werror` and zero leaks.
2. **Distilled PR #4025 differential oracle (`conformance/differential/` + `scripts/run-differential.sh`):**
   * Extracted 24 checked-in golden vectors (`conformance/differential/vectors/distilled-oracle.json`) from pinned Distilled commit `cd951589d8b6`.
   * Built compiled Blood differential runner (`conformance/differential/runner/`) and `compare.mjs`: 24/24 operations, 3/3 pagination flows, and 4/4 error formats verified with 0 unexplained mismatches (5 exact matches on ARM, 19 documented Microsoft-over-Distilled divergences).
3. **Official Microsoft REST API fixtures (`conformance/fixtures/microsoft/` + `conformance/microsoft_fixtures_tests.blood`):**
   * Validated against official `azure-rest-api-specs@699b1cecd72b` JSON examples (`CreateResourceGroup.json`, Key Vault `7.5` secret examples) and Storage XML shapes (4/4 passing).
   * Caught and fixed a real RFC 6454 origin-normalization bug in `azure.core.parse_origin` where explicit `:443` on Key Vault `nextLink` URLs was rejected against implicit-port `https://` endpoints.
4. **Live local Azurite `3.38.0` HTTPS + Basic OAuth integration (`conformance/emulator/` + `scripts/run-azurite-tests.sh`):**
   * Passed 12/12 end-to-end checks across Blob and Queue over HTTPS with local CA verification, negative untrusted-cert `TlsError` check, binary NUL/non-UTF-8 payloads, `NextMarker` pagination, XML special-char round-trips, and real 404/409 XML error decoding without `--skipApiVersionCheck`.
5. **Negative, edge-case, and security matrix (`conformance/edge_security_tests.blood` + `docs/test-results.md`):**
   * Passed 7/7 matrix tests covering malformed JSON/XML, empty responses, binary bytes, HTTP 401/403/404/409/429/5xx, token expiry auto-refresh, retry exhaustion, malicious `nextLink`/LRO URLs, and LRO `Failed`/`Canceled`/timeout.
   * Workspace totals: 49/49 `blood test` passing, 0 `blood lint` findings, 1,278 generated LOC, 6,660 total Blood LOC.

## Completed Tasks (Phase 4)

1. **Allowlists, safety guards, and environment template (`conformance/live/`):**
   * `conformance/live/allowlist.json`: enforces `BLOOD_AZURE_LIVE_TESTS=1`, `Standard_LRS` StorageV2 (HTTPS-only, no public blob access), `standard` RBAC Key Vault, single-region policy, mandatory `rg-blood-azure-test-*` prefix, mandatory tags (`project=blood-azure`, `purpose=v0.1.0-live-validation`, `expiry` <= 7 days), and explicit forbidden resource/SKU list.
   * `conformance/live/env.example` and gitignored `conformance/live/evidence/` (with `.gitkeep`).
2. **Turnkey live-test scripts (`scripts/`):**
   * `scripts/live-common.sh`: strict `set -euo pipefail` guards and `redact_secrets` helper stripping Bearer tokens, JWTs, and `client_secret` values.
   * `scripts/live-provision.sh`: supports `--dry-run`, creates tagged RG, `Standard_LRS` StorageV2, `standard` RBAC Key Vault, and RG-scoped data-plane RBAC roles.
   * `scripts/live-smoke.sh` + `conformance/live/runner/` (`azure.conformance.live`): compiled Blood live smoke binary enforcing `BLOOD_AZURE_LIVE_TESTS=1` in-binary, exercising `AzureCliCredential` across ARM/Storage/Key Vault scopes, ARM CRUD + optional LRO, Blob binary CRUD + 404, Queue XML CRUD + 404, Key Vault secret CRUD + 404, and optional `ClientSecretCredential`, capturing redacted evidence.
   * `scripts/live-cleanup.sh` and `scripts/live-inventory.sh`: RG-scoped cleanup, soft-deleted Key Vault reporting with purge command, and post-cleanup subscription audit returning non-zero if any lingering resources remain.
3. **Offline dry-run verification (`scripts/test-live-scripts-dryrun.sh`):**
   * Passed 12/12 checks offline against a stub `az` executable (zero network calls): `bash -n` on all scripts, refusal without `BLOOD_AZURE_LIVE_TESTS=1`, refusal on forbidden SKUs, mismatched subscription IDs, unsafe RG names, and multi-region locations, `--dry-run` non-mutation, full stub provision -> inventory -> cleanup lifecycle, and `redact_secrets` verification.
4. **Documentation and free-runner offline CI:**
   * Added `conformance/live/README.md`, `docs/cost-control.md`, `docs/limitations.md`, `LICENSE` (Apache-2.0), `NOTICE`, `README.md`, `ROADMAP.md`, `CHANGELOG.md`, and `.github/workflows/ci.yml` (offline gates only, `BLOOD_AZURE_LIVE_TESTS: "0"`).

## Verification Results (Phase 4 Gate, all 9 offline gates)

* `blood test`: `51/51 passed, 0 failed, 0 refused` (`2747ms`)
* `blood check`: `ok: check` (`3306ms`)
* `blood lint`: `ok: 0 lint findings` (`151ms`)
* `./scripts/run-transport-asan.sh`: `9/9` checks passed (`1229ms`, zero leaks/UB)
* `./scripts/run-vertical-slice.sh`: `7/7` E2E checks passed (`1109ms`, `token_hits: 1`, `arm_hits: 9`)
* `./scripts/run-differential.sh`: `24/24` ops, `3/3` pagination, `4/4` error formats, `0` unexplained mismatches (`1199ms`)
* `./scripts/run-azurite-tests.sh`: `12/12` checks passed over HTTPS + local CA + Basic OAuth (`5272ms`)
* `./scripts/test-live-scripts-dryrun.sh`: `12/12` offline guard and stub-`az` lifecycle checks passed (`341ms`)
* Codegen determinism: identical SHA-256 (`c16d6c64a35e2f42143242c2d415541a277a3e36ca6087ffe148bfcae3015b53`), `0` `git diff` (`84ms`)

## Phase 5 Owner Checklist (Pending Explicit Owner Execution)

1. Activate Azure Free Account ($200 credit / 30 days, keep spending limit active, do not upgrade to Pay-As-You-Go).
2. Configure Cost Management budget alerts at $5 and $10 on the trial subscription.
3. Run `az login` and copy `conformance/live/env.example` to `conformance/live/.env` (gitignored) with `BLOOD_AZURE_LIVE_TESTS=1`, your trial subscription ID, and `BLOOD_AZURE_TEST_RG=rg-blood-azure-test-v010`.
4. Source `.env` and run `./scripts/live-provision.sh --dry-run` then `./scripts/live-provision.sh`.
5. Wait 60 to 120 seconds for RBAC propagation, then run `./scripts/live-smoke.sh`.
6. Immediately run `./scripts/live-cleanup.sh` and confirm `./scripts/live-inventory.sh` exits 0 (purging any soft-deleted test Key Vault if reported).
