# Limitations and Experimental Status

`blood-azure` v0.1.0 is **experimental**. It has not yet undergone an independent security audit, and Phases 0 through 4 have been validated offline only (against unit mocks, Microsoft REST API fixtures, the Distilled PR #4025 differential oracle, and local Azurite 3.38.0). Live Azure validation (Phase 5) is pending owner execution.

## Toolchain and Platform Prerequisites

* **Blood compiler pin:** Built and tested strictly against Blood `0.0.24` (store vintage `#e480e909`). Blood is pre-alpha and does not guarantee backward compatibility before 1.0.
* **Native C FFI transport dependency:** `azure.transport` uses a minimal C11 shim over `libcurl` (`libcurl4-openssl-dev` on Linux, system `libcurl` on macOS) and Clang 16+. Blood's built-in `http` and `tls` packages are unaudited and intentionally avoided.
* **Windows:** Not tested in v0.1.0. Linux x86-64-v3 is verified; macOS arm64 link flags are configured in `azure/transport/package.blood` and await native macOS CI or manual testing.

## Offline vs. Live Azure Gaps

* **Azurite fidelity:** Azurite 3.38.0 validates Blob and Queue wire protocols over local HTTPS with basic OAuth, binary bodies, XML errors, and marker pagination. It does not validate real Microsoft Entra ID JWT issuance, Azure RBAC propagation delays, real Key Vault soft-delete and purge behavior, or ARM LRO polling against live Azure control-plane endpoints.
* **Credential coverage:** `azure.identity` implements `AzureCliCredential`, `ClientSecretCredential`, `StaticCredential`, and `CachedCredential` (per-scope caching with 300s safety skew). Managed Identity (IMDS / App Service / Container Apps), Workload Identity Federation, and interactive browser credentials are deferred to post-v0.1.0.

## Code Generator and OpenAPI Scope

* **Curated P0 surface:** v0.1.0 covers 24 operations across 4 packages (`azure.resources`, `azure.storage.blob`, `azure.storage.queue`, `azure.keyvault.secrets`) extracted from pinned `Azure/azure-rest-api-specs` into compact versioned IR files under `specs/ir/`.
* **Unsupported OpenAPI constructs in v0.1.0:** Discriminated polymorphic unions (`discriminator` / `allOf` inheritance chains), multipart/form-data streaming uploads, chunked block-blob staging (`PutBlock` / `PutBlockList`), SAS token signing, and Storage SharedKey HMAC authentication are out of scope for v0.1.0.
* **Response size cap:** `azure.transport` enforces a bounded `max_response_bytes` ceiling per request (default 16 MiB) and disables automatic HTTP redirects to prevent credential leakage and unbounded memory growth.
