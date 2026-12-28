# blood-azure Architecture and Phase 0 Recommendations

Status: Phase 0 baseline (verified against Blood `0.0.24`)

## 1. Workspace and Package Layout

`blood-azure` follows the modular workspace split validated in `blood-aws`, adapted to Blood `0.0.24` capability enforcement:

```text
workspace.blood (toolchain: "0.0.24")
├── azure/core        # Pure Blood runtime: HttpRequest/HttpResponse, Transport/TokenCredential/Endpoint services, AzureError, JSON pipeline (caps: [])
├── azure/transport   # [Phase 1] Isolated libcurl C FFI transport layer (ffi: Ffi { ... }, caps: [.Net])
├── azure/identity    # [Phase 1] Azure CLI and ClientSecret TokenCredential layers + expiry/scope-aware token cache
├── azure/resources   # Generated ARM Microsoft.Resources client (depends on azure.core only, caps: [])
├── azure/storage/    # [Phase 2] blob and queue clients (independent packages)
├── azure/keyvault/   # [Phase 2] secrets client (independent package)
└── conformance       # Offline wire-level, differential, and emulator tests
```

Key boundary: `azure.core` and all generated service packages declare `caps: []` and zero FFI. Callers wire concrete host capabilities (`azure.transport`, `azure.identity`) at the application root via Blood `provide { ... }`, and tests wire pure in-memory mock layers with zero network or filesystem access.

## 2. Effect and Layer Pipeline

Operations declare their exact effect requirements in Blood signatures:

```blood
pub fn list_resource_groups(req: ListResourceGroupsRequest) -> ResourceGroupListResult
    needs { azure.core.Transport, azure.core.TokenCredential, azure.core.Endpoint }
    fails { azure.core.AzureError }
```

Execution flow:
1. Generated service function encodes path segments and query parameters (preserving literal `$` in OData keys like `$filter` and `$top`) and constructs the full URL from `azure.core.Endpoint.base_url()`.
2. `azure.core.send_json` requests a scoped bearer token from `azure.core.TokenCredential.get_token(scope)` (ARM uses `https://management.azure.com/.default`).
3. Request headers (`Authorization: Bearer ...`, `Accept: application/json`, and `Content-Type` when a body is present) are attached and dispatched to `azure.core.Transport.send(req)`.
4. Non-2xx responses are decoded via `azure.core.decode_error_response` into `AzureError`.
5. 2xx JSON payloads are decoded via `std.json.decode_bytes<T>`, mapping parse failures to `ErrorKind.Serialization`.

In Phase 1, retry policy (`Retry`, `Clock`, `Random`) and pagination/LRO helpers will layer onto this pipeline using Blood wrapping layers without changing generated operation signatures.

## 3. Identity, Errors, Pagination, and LRO Plan

* **Identity:** Distinct OAuth2 scopes per service plane (ARM: `https://management.azure.com/.default`, Storage: `https://storage.azure.com/.default`, Key Vault: `https://vault.azure.net/.default`). Tokens and `Authorization` headers are never formatted into `AzureError` or logs.
* **Errors:** Unified `AzureError` struct with `ErrorKind` (`Transport`, `Auth`, `Service`, `Serialization`, `Throttled`, `Timeout`, `Config`), HTTP `status`, Azure `code`, `message`, `target`, `request_id` (`x-ms-request-id`), `correlation_id` (`x-ms-correlation-request-id`), and `retry_after` (`Retry-After`). Verified in Phase 0 for 404 `ResourceGroupNotFound`, 401 `AuthenticationFailed`, 429 `TooManyRequests`, malformed JSON, and credential failures.
* **Pagination (Phase 1/2):** Preserve service-supplied `nextLink` / Storage markers. Validate scheme (`https`) and host against the configured endpoint before forwarding bearer tokens to prevent credential leakage across untrusted hosts.
* **LRO (Phase 1/2):** Explicit per-operation LRO metadata in IR handling `Azure-AsyncOperation`, `Operation-Location`, `Location`, `Retry-After`, and `provisioningState` with bounded polling deadlines.

## 4. Prioritized Builder-Ready Recommendations

### A. Code Generation Strategy

**Priority 1 (Recommended): Compact versioned Azure IR + standalone deterministic Node.js generator (`codegen/`), selectively consuming Distilled's Azure patches and differential oracle patterns.**

* **Evidence:**
  * Distilled PR #4025 (`cd951589d8b6`) targets Blood `0.0.19`, depends on Blood's unaudited `http` and `tls` packages in `blood/core/package.blood`, bundles 320+ Azure services into one `azure` package (`resources/operations.blood` alone is 738 KB), and couples `blood.ts` (200 KB) tightly to Distilled's Smithy AST monorepo.
  * Our standalone Phase 0 pipeline (`codegen/extract-arm-ir.mjs` + `codegen/generate.mjs`, zero external npm dependencies) extracted `ResourceGroups_List` and `ResourceGroups_Get` directly from Microsoft's authoritative `2025-04-01/resources.json`, generated 127 LOC of idiomatic Blood `0.0.24` using `@derive(std.Json, Eq)`, passed `blood check` (273ms), `blood lint` (0 findings, 83ms), `blood test` (10/10 passing, 853ms), and verified byte-identical SHA-256 determinism across repeated runs.
* **Acceptance check:** For every P0 service (`resources`, `storage.blob`, `storage.queue`, `keyvault.secrets`), regenerating from `specs/ir/*.ir.json` produces zero `git diff`, passes `blood check` and `blood lint` with zero findings, and passes wire-level comparisons against both Microsoft REST examples and Distilled reference vectors.

**Priority 2 (Rejected for v0.1.0): Adapting Distilled's `blood.ts` directly.**
* High coupling to Distilled's Smithy monorepo, Blood `0.0.19` syntax/runtime drift, and unaudited `http`/`tls` dependencies outweigh the extraction benefit for a focused 4-service v0.1.0 SDK. Keep Distilled strictly as a read-only patch catalog and differential conformance oracle.

**Priority 3 (Deferred post-v0.1.0): Pure Blood code generator.**
* Desirable after v0.1.0 once the Azure IR schema stabilizes across ARM JSON and Storage XML protocols.

### B. Native HTTP/TLS Transport Strategy

**Priority 1 (Recommended for Phase 1): Minimal `libcurl` C FFI shim inside an isolated `azure.transport` package.**

* **Evidence:**
  * Blood `0.0.24` `ffi: Ffi { symbols, linux: Link { ... }, macos: Link { ... } }` cleanly supports per-OS C source compilation and system library linking (proven in `blood-aws/aws/crt/package.blood`).
  * On this Linux box, `libcurl4t64` `8.14.1` linked against `OpenSSL/3.5.10` (with HTTP/2, brotli, zstd, and system CA store) is already installed; macOS ships system `libcurl` and headers out of the box.
  * **Environment gap noted:** `libcurl4-openssl-dev` headers (`/usr/include/curl/curl.h`, `libcurl.pc`) are not yet installed on this Linux box. Installing `libcurl4-openssl-dev` (or vendoring/configuring curl headers for the C shim) is a prerequisite for Phase 1 Linux native compilation.
  * `libcurl` provides certificate and hostname verification (`CURLOPT_SSL_VERIFYPEER`, `CURLOPT_SSL_VERIFYHOST`), connection/request timeouts, arbitrary headers, binary request/response bodies, and bounded response callbacks in ~200 lines of auditable C11.
* **Acceptance check:** `azure.transport` compiles with `-Wall -Wextra`, passes `blood check` and `blood lint`, enforces TLS certificate and hostname verification by default, passes bounded-response and timeout tests against a local mock HTTP/HTTPS server, and runs cleanly under AddressSanitizer/UBSan with zero leaks.

**Priority 2 (Fallback if `libcurl4-openssl-dev` cannot be installed on Linux): Thin OpenSSL 3.5 (`libssl-dev` is already installed on this box) + minimal HTTP/1.1 C11 shim.**
* Higher maintenance cost than `libcurl` (manual HTTP/1.1 framing, chunked transfer encoding, redirects, and proxy handling). Only pursue if `libcurl` dev headers remain unavailable.

**Priority 3 (Explicitly forbidden): Blood's built-in `pkg/http` and `pkg/tls`.**
* Explicitly marked unaudited and not for production in Blood `0.0.24` documentation.
