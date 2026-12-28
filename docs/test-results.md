# Phase 3 Offline Validation Results

Date: December 26, 2026 (America/New_York)
Scope: Strictly $0 local-first offline validation of all four P0 `blood-azure` clients (`azure.resources`, `azure.storage.blob`, `azure.storage.queue`, `azure.keyvault.secrets`), `azure.core`, `azure.identity`, and `azure.transport`.

## Pinned Toolchain and Oracles

* Blood compiler: `0.0.24` (store vintage `#e480e909`)
* Clang: `19.1.7` (`x86_64-pc-linux-gnu`)
* libcurl: `8.14.1` (OpenSSL `3.5.10`)
* Node.js: `v24.22.3`
* Azurite emulator: `3.38.0` (installed inside gitignored `.upstream-cache/azurite`)
* Distilled PR #4025 oracle: `alchemy-run/distilled` commit `cd951589d8b6c27a64d92b9e7cb2d8dc83332161`
* Microsoft Azure REST API specs: `Azure/azure-rest-api-specs` commit `699b1cecd72ba8c3fb61586603b1225b0abfcb20`

## Gate Summary

| Gate | Command | Result | Wall Time |
|---|---|---|---|
| Unit and conformance tests | `blood test` | 49/49 passed, 0 failed, 0 refused | 2848 ms |
| Workspace typecheck | `blood check` | ok | 3085 ms |
| Workspace lint | `blood lint` | 0 lint findings | 139 ms |
| Native transport memory safety | `./scripts/run-transport-asan.sh` | 9/9 passed (ASan + UBSan, `-Werror`) | 1201 ms |
| Local mock vertical slice | `./scripts/run-vertical-slice.sh` | 7/7 passed (`token_hits=1`, `arm_hits=9`, `retry_429_hits=1`) | 4991 ms |
| Distilled differential oracle | `./scripts/run-differential.sh` | 24/24 ops, 3/3 pagination, 4/4 errors, 0 unexplained mismatches | 2001 ms |
| Azurite HTTPS/OAuth integration | `./scripts/run-azurite-tests.sh` | 12/12 passed over HTTPS + local CA verification + basic OAuth | 5198 ms |
| Deterministic codegen | `node codegen/generate-all.mjs` (x2) | Identical SHA-256 `c16d6c64a35e2f42...c2d41554` and 0 `git diff` | < 100 ms |

## Source 1: Distilled PR #4025 Differential Oracle

Harness: `conformance/differential/extract-distilled-vectors.mjs`, `conformance/differential/vectors/distilled-oracle.json`, `conformance/differential/runner/main.blood`, `conformance/differential/compare.mjs`, and `scripts/run-differential.sh`.

The compiled Blood differential binary executes all 24 P0 operations, 3 pagination flows (`arm_next_link`, `storage_next_marker`, `keyvault_next_link`), and 4 error formats (`arm_404_json`, `keyvault_404_json`, `blob_409_xml`, `queue_404_xml`) through the generated Blood clients and emits canonical wire JSON (with `Authorization` redacted to `Bearer <redacted>`). `compare.mjs` verifies HTTP method, URL path, fixed and optional query parameters, required headers, OAuth audience scope, serialized request body, response decoding, pagination, and error mapping against the checked-in Distilled vectors.

* Operations verified: 24/24
* Exact matches with Distilled: 5/24 (`ResourceGroups_List`, `ResourceGroups_Get`, `ResourceGroups_CreateOrUpdate`, `ResourceGroups_Delete`, `Resources_ListByResourceGroup`)
* Documented Microsoft-over-Distilled divergences: 19/24
* Unexplained mismatches: 0

### Documented Divergences (Microsoft Spec Authoritative)

1. `ResourceGroups_CheckExistence` (1 op): Distilled `packages/azure/src/services/resources.ts` omits this `HEAD` operation entirely. `blood-azure` implements it per Microsoft's `2025-04-01` `resources.json` spec (204 -> `true`, 404 -> `false`).
2. `azure.storage.blob` (7 ops): HTTP method, URI, `restype=container`, `comp=list`, `x-ms-blob-type: BlockBlob`, `x-ms-version` header location, and OAuth scope (`https://storage.azure.com/.default`) match Distilled identically. Distilled sets preview `x-ms-version: 2027-03-07`; `blood-azure` pins Microsoft GA stable `2024-08-04` (verified live against Azurite `3.38.0` without `--skipApiVersionCheck`).
3. `azure.storage.queue` (7 ops): HTTP method, URI, `comp=list`, `peekonly=true`, `<QueueMessage>` XML root, `x-ms-version` header location, and OAuth scope match Distilled identically. Distilled sets preview `x-ms-version: 2026-04-06`; `blood-azure` pins Microsoft stable `2018-03-28` (verified live against Azurite `3.38.0` without `--skipApiVersionCheck`).
4. `azure.keyvault.secrets` (4 ops): HTTP method, URI, `nextLink`, JSON payload shape, and OAuth scope (`https://vault.azure.net/.default`) match Distilled identically. Distilled sets `api-version=2026-04-01`; `blood-azure` pins Microsoft GA stable `7.5`.

## Source 2: Official Microsoft REST API Examples

Fixtures under `conformance/fixtures/microsoft/` (copied verbatim from `Azure/azure-rest-api-specs@699b1cecd72b`) and tests in `conformance/microsoft_fixtures_tests.blood` (4/4 passing):

* `ResourceGroups_CreateOrUpdate` (`CreateResourceGroup.json`, API `2025-04-01`)
* `SetSecret`, `GetSecret`, `GetSecrets`, `DeleteSecret` (`7.5/examples/*-example.json`)
* Canonical Microsoft Storage Blob and Queue XML enumeration and message responses

Real bug caught and fixed by Microsoft fixtures: `GetSecrets-example.json` emits a `nextLink` with an explicit default HTTPS port (`https://myvault.vault.azure.net:443/secrets?...`). `azure.core.parse_origin` previously compared raw authority strings and rejected `:443` against implicit-port `https://myvault.vault.azure.net`. `parse_origin` now normalizes default ports (`:443` for `https`, `:80` for `http`) per RFC 6454 while still rejecting non-default port mismatches, untrusted hosts, and `https` to `http` downgrades.

## Source 3: Azurite 3.38.0 Local Storage Emulator (HTTPS + Basic OAuth)

Harness: `conformance/emulator/main.blood` and `scripts/run-azurite-tests.sh` (12/12 passing).

* Transport: real `azure.transport` C11 libcurl FFI with `verify_tls: true` and optional `ca_bundle_path` (`CURLOPT_CAINFO`) pointing to a locally generated ephemeral self-signed PEM certificate in `/tmp` (SAN `IP:127.0.0.1,DNS:localhost`).
* Negative TLS check: confirmed that omitting `ca_bundle_path` rejects Azurite's self-signed certificate with `ErrorKind.Transport` (`TlsError`), proving `CURLOPT_SSL_VERIFYPEER=1` and `CURLOPT_SSL_VERIFYHOST=2` are enforced.
* Auth: emulator-only unsigned dummy JWT (`aud: "https://storage.azure.com"`, `iss: "https://sts.windows.net/..."`, `iat`, `nbf`, `exp`, `scp: "user_impersonation"`) with Azurite `--oauth basic`. No real Azure credentials are used.
* API version compatibility: Azurite `3.38.0` accepted both Blob `2024-08-04` and Queue `2018-03-28` natively without `--skipApiVersionCheck`.
* Blob checks: create 3 containers, duplicate container 409 `ContainerAlreadyExists` XML error, `list_containers` and `list_containers_all` `NextMarker` pagination, binary upload and download byte-for-byte equality (14 bytes including `0x00` NUL and `0xFF/0xFE/0x80/0xC0` non-UTF-8 bytes), `list_blobs_all` `NextMarker` pagination, `delete_blob`, `delete_container`, 404 `BlobNotFound` and 404 `ContainerNotFound` XML errors.
* Queue checks: create 2 queues, `list_queues_all` `NextMarker` pagination, `enqueue_message` with XML special characters (`<hello> & "world" 'blood'`), `peek_messages` XML unescaping round-trip, `dequeue_messages`, `delete_message` with `PopReceipt`, empty queue verification, `delete_queue`, and 404 `QueueNotFound` XML error.
* Known Azurite limitation (per Microsoft docs and BRIEF.md): Azurite `--oauth basic` skips JWT signature verification and Azure RBAC enforcement. Live Entra ID authentication and RBAC remain deferred to Phase 5 after explicit owner approval.

## Edge, Negative, Security, and Memory-Safety Matrix

Covered across `conformance/edge_security_tests.blood` (7/7), `azure/core/core_tests.blood`, `azure/identity/identity_tests.blood`, `azure/transport/transport_tests.blood`, and `azure/transport/c/test_transport_asan.c` (9/9):

* Malformed JSON and malformed XML -> `ErrorKind.Serialization`
* Empty responses (200/204) and binary NUL / non-UTF-8 payloads -> lossless round-trip
* HTTP 401/403 (`.Auth`), 404/409/500/502/503 (`.Service`), 429 (`.Throttled` with `Retry-After`), 504 (`.Timeout`)
* Token expiry and automatic refresh via injectable `Clock` (300s safety skew)
* Retry exhaustion (bounded `max_retries: 2` performs 3 total attempts and returns final 503 `ServiceUnavailable`)
* Malicious continuation URLs rejected on both `nextLink` and LRO polling URLs (untrusted host, `https` to `http` downgrade, non-default port mismatch)
* LRO polling failure (`Failed` with inner code, `Canceled`) and polling timeout (`max_polls` exceeded -> `ErrorKind.Timeout`)
* Native transport memory safety: 9/9 C checks pass under `clang -std=c11 -Wall -Wextra -Werror -fsanitize=address,undefined` with zero warnings, leaks, or UB (including `ca_bundle_path` NUL-byte rejection and custom CA path cleanup)
* Deterministic codegen: two consecutive regenerations produce identical SHA-256 and zero `git diff`.
