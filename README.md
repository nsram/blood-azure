# blood-azure

> **New to the cloud or Azure? Start with the [beginner tutorial](docs/tutorial.html).** It explains the cloud, Azure vocabulary, identity, the four services, REST calls, the SDK design, and every test you can run yourself.
>
> GitHub shows `.html` files as source. To read the tutorial, open `docs/tutorial.html` in a browser from a local checkout. If GitHub Pages is enabled from `main` / root, the expected address is https://nsram.github.io/blood-azure/docs/tutorial.html.

**Status: Experimental (`v0.1.0-pre`).** Offline conformance and Azurite integration tests pass; live Azure validation (Phase 5) is pending owner execution. Do not treat this release as production ready until security review and live validation are complete.

`blood-azure` is a standalone, effect-native Microsoft Azure SDK for the [Blood](https://github.com/anomalyco/blood) programming language (pinned to Blood `0.0.24`, Apache-2.0).

## Packages

Each service package compiles independently and uses pure Blood (`caps: []`) against the `azure.core` effect pipeline. Native C FFI is isolated strictly to `azure.transport`.

| Package | Description | API Version | Operations |
| :--- | :--- | :--- | :--- |
| `azure.core` | Pure Blood HTTP pipeline, retries, pagination, XML/JSON codecs, LRO poller, typed `AzureError` | n/a | Core |
| `azure.transport` | Minimal C11 `libcurl` FFI transport with TLS peer/hostname verification enabled by default | n/a | Transport |
| `azure.identity` | `AzureCliCredential`, `ClientSecretCredential`, `StaticCredential`, per-scope `TokenCache` | OAuth2 v2 | Auth |
| `azure.resources` | ARM Resource Groups and Resource listing (including LRO delete polling) | `2025-04-01` | 6 |
| `azure.storage.blob` | Blob containers and binary blob CRUD + `NextMarker` pagination | `2024-08-04` | 7 |
| `azure.storage.queue` | Storage queues and XML message enqueue/peek/dequeue/delete | `2018-03-28` | 7 |
| `azure.keyvault.secrets` | Key Vault secret set/get/list/delete with `nextLink` pagination | `7.5` | 4 |

## Prerequisites

* Blood `0.0.24` (`~/.blood/bin/blood`)
* Clang 16+ (tested with Clang `19.1.7`)
* `libcurl` development headers (`libcurl4-openssl-dev` on Debian/Ubuntu; system `libcurl` on macOS)
* Node.js 20+ (zero npm dependencies) for deterministic codegen and offline conformance scripts
* Optional: Azurite (`npx azurite`) for local HTTPS Blob and Queue emulator tests

## Quick Verification (Offline, $0)

```bash
# Core Blood workspace gates
blood test
blood check
blood lint

# C11 transport ASan/UBSan memory safety suite
./scripts/run-transport-asan.sh

# Local 127.0.0.1 mock HTTP end-to-end vertical slice
./scripts/run-vertical-slice.sh

# Distilled PR #4025 differential oracle (24/24 ops)
./scripts/run-differential.sh

# Live local Azurite HTTPS + Basic OAuth integration suite (12/12 checks)
./scripts/run-azurite-tests.sh

# Phase 4 live-script guardrails and stub-az dry-run checks (12/12 checks)
./scripts/test-live-scripts-dryrun.sh

# Deterministic codegen verification
node codegen/generate-all.mjs
git diff --exit-code
```

## Documentation

* `docs/tutorial.html`: beginner tutorial for readers new to the cloud and Azure, including a guide to running every test
* `docs/architecture.md`: workspace boundaries, effect layers, transport security model, and codegen pipeline
* `docs/test-results.md`: full offline conformance, Microsoft REST fixture, Azurite, and ASan/UBSan results
* `docs/cost-control.md`: SKU allowlist, expected Phase 5 consumption estimates, and cleanup checklist
* `docs/limitations.md`: experimental status, unsupported OpenAPI features, and platform prerequisites
* `conformance/live/README.md`: step-by-step manual runbook for Phase 5 live Azure validation
* `UPSTREAM.md`: pinned upstream commits and attribution

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
