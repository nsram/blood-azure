# Upstream Audit and Dependency Inventory

Audit date: December 26, 2026 (America/New_York)

## Pinned Toolchain and Upstream Revisions

| Component | Source | Pinned Revision / Version | License | Role in blood-azure |
|---|---|---|---|---|
| Blood compiler | `~/.blood/bin/blood` | `0.0.24` (store vintage `#e480e909`) | Apache-2.0 / MIT | Pinned compiler and test runner |
| C compiler | Debian Clang | `19.1.7` (`x86_64-pc-linux-gnu`) | Apache-2.0 with LLVM Exception | Native FFI builds (Phase 1+) |
| Node.js | System runtime | `v24.22.3` | MIT | Build-time IR extraction and deterministic codegen |
| `blood-aws` | `https://github.com/guizmaii-opensource/blood-aws` | `f60fe8716f2603b4a8a150f33d2d993e54973024` | Apache-2.0 | Architectural blueprint (studied) |
| `distilled` (PR #4025) | `https://github.com/alchemy-run/distilled` (`refs/pull/4025/head`) | `cd951589d8b6c27a64d92b9e7cb2d8dc83332161` (base `main`: `c822c79c41a73fd67a448b6d14bf7a5df8b7565f`) | Apache-2.0 | Generator, Azure patches, and differential oracle reference (studied) |
| `azure-rest-api-specs` | `https://github.com/Azure/azure-rest-api-specs` | `699b1cecd72ba8c3fb61586603b1225b0abfcb20` | MIT | Authoritative Microsoft Azure REST API OpenAPI/Swagger specs and examples |

All upstream repositories are cached locally under `.upstream-cache/`, which is gitignored so the `blood-azure` repository stays small and self-contained.

## Audit Findings by Repository

### 1. `guizmaii-opensource/blood-aws`

* Pins Blood `0.0.23` in `workspace.blood` (`Blood 0.0.24` refuses checkouts pinned older than `0.0.24` unless `BLOOD_TOOLCHAIN` is overridden).
* **Reusable architectural patterns (studied, not copied verbatim):**
  * Clean workspace separation between pure Blood core (`aws`, `caps: [.Clock, .Env, .Random]`, zero FFI, zero `.Net`), isolated native C FFI transport (`aws.crt`, using `ffi: Ffi { symbols: [...], linux: Link { ... }, macos: Link { ... } }`), and independent generated service packages (`aws.s3`, `aws.dynamodb`, etc.).
  * Effect-based `Transport` and credential injection so service packages compile and run offline tests against fake layers with zero network capabilities.
  * Unified `ErrorKind` enum and structured error type preserving HTTP status, service error code, and request identifiers.
  * `blood-lint.json` configuration (`{"allow": ["unmarked_copy"]}`).
* **Not reused:** AWS CRT (`s2n` + AWS-LC), SigV4 signing, Smithy XML/CBOR/Query protocol machinery, and AWS endpoint rules.

### 2. `alchemy-run/distilled` PR #4025

* `blood/README.md` explicitly states it was written against Blood `0.0.19` and warns that Blood's TLS and cryptography are unaudited.
* `blood/core/package.blood` directly depends on Blood's unaudited `http` and `tls` packages (`Dep { name: "tls", source: .Blood, caps: [.Fs] }`), which violates `blood-azure`'s transport security requirement.
* `blood/azure/` bundles all 320+ Azure services into a single `azure` package (`blood/azure/resources/operations.blood` is 738 KB and `types.blood` is 530 KB).
* `packages/dev/src/codegen/blood.ts` (200 KB) and `blood-client.ts` (85 KB) are tightly coupled to Distilled's monorepo Smithy AST pipeline (`@distilled.cloud/core/trait`, `@distilled.cloud/core/protobuf`, `./generator.ts`, `./operations.ts`) and emit calls to `distilled.Runtime`, `distilled.execute`, `distilled.Telemetry`, and `http.Method`.
* **Reusable components for later phases:**
  * `packages/azure/patches/{resources,storage-blob,storage-queue,keyvault-secrets}/` document real Azure OpenAPI spec quirks (audience scopes, service error catalogs, sensitive fields).
  * `packages/azure/src/{errors.ts,protocol.ts,credentials.ts,retry.ts,retry-after.ts,storage.ts}` serve as protocol and error-matching cross-checks.
  * `scripts/compare-blood.ts` provides a proven offline differential testing structure (comparing serialized requests, response decoding, error mapping, and pagination walks).

### 3. `Azure/azure-rest-api-specs`

* Authoritative source for ARM `Microsoft.Resources` Swagger spec at `specification/resources/resource-manager/Microsoft.Resources/resources/stable/2025-04-01/resources.json`.
* Confirmed `ResourceGroups_List` (`GET /subscriptions/{subscriptionId}/resourcegroups`, `x-ms-pageable.nextLinkName: "nextLink"`, optional `$filter` and `$top`, required `api-version=2025-04-01`) and `ResourceGroups_Get` (`GET /subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}`).
* Official example `examples/CreateResourceGroup.json` provides the canonical 200 `ResourceGroup` JSON payload used in our offline wire test.

## Dependency and Licensing Inventory (Phase 0)

| Package / Artifact | Runtime or Build-Time | Source | License | Notes |
|---|---|---|---|---|
| `azure.core` | Runtime | Original Blood code | Apache-2.0 | Uses Blood `std` only; `caps: []` |
| `azure.resources` | Runtime | Generated from Microsoft Swagger IR | Apache-2.0 | Depends only on `azure.core`; `caps: []` |
| `azure.conformance` | Test-only | Original Blood tests + Microsoft example fixture | Apache-2.0 | Offline wire tests; `caps: []` |
| `codegen/extract-arm-ir.mjs` | Build-time | Original Node.js script (zero npm deps) | Apache-2.0 | Reads `azure-rest-api-specs` JSON |
| `codegen/generate.mjs` | Build-time | Original Node.js script (zero npm deps) | Apache-2.0 | Reads `specs/ir/*.ir.json`, emits Blood 0.0.24 |
| `libcurl` (planned Phase 1) | Native runtime (isolated in `azure.transport`) | System `libcurl` (OpenSSL 3.5.10 on Linux, system curl on macOS) | curl license (MIT-like) | Runtime `libcurl4t64` 8.14.1 present on Linux box; `libcurl4-openssl-dev` headers needed for Phase 1 C compilation |

No third-party source code was copied verbatim in Phase 0.


## Phase 2 Pinned Service Specs (all from `Azure/azure-rest-api-specs@699b1cecd72ba8c3fb61586603b1225b0abfcb20`, MIT)

| Package | API Version | Spec File Path | Operations |
|---|---|---|---|
| `azure.resources` | `2025-04-01` | `specification/resources/resource-manager/Microsoft.Resources/resources/stable/2025-04-01/resources.json` | 6 (`ResourceGroups_List`, `Get`, `CreateOrUpdate`, `Delete` LRO, `CheckExistence`, `Resources_ListByResourceGroup`) |
| `azure.storage.blob` | `2024-08-04` | `specification/storage/data-plane/BlobStorage/stable/2024-08-04/blob.json` | 7 (`Container_Create`, `Container_Delete`, `Service_ListContainersSegment`, `BlockBlob_Upload`, `Blob_Download`, `Blob_Delete`, `Container_ListBlobFlatSegment`) |
| `azure.storage.queue` | `2018-03-28` | `specification/storage/data-plane/QueueStorage/stable/2018-03-28/queue.json` | 7 (`Queue_Create`, `Queue_Delete`, `Service_ListQueuesSegment`, `Messages_Enqueue`, `Messages_Dequeue`, `Messages_Peek`, `MessageId_Delete`) |
| `azure.keyvault.secrets` | `7.5` | `specification/keyvault/data-plane/Secrets/stable/7.5/secrets.json` | 4 (`SetSecret`, `GetSecret`, `GetSecrets`, `DeleteSecret`) |

Distilled patches consulted for wire quirks:
* `keyvault-secrets/GetSecret.json`: `{secret-version}` is optional (omitted segment fetches latest version).
* `storage-blob/BlobItemInternal.json`: `<Deleted>` and `<Snapshot>` are omitted for live base blobs.
* `storage-blob/service-errors.json` & `storage-queue/service-errors.json`: Storage errors return `x-ms-error-code` header and `<Error><Code>...</Code><Message>...</Message></Error>` XML envelope.
