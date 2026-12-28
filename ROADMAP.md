# blood-azure Roadmap

## v0.1.0 (Current Milestone)

* **Phase 0 (Done):** Upstream audit (`blood-aws`, `distilled` PR #4025, `azure-rest-api-specs`), pinned Blood `0.0.24`, compact IR proof of concept.
* **Phase 1 (Done):** Isolated C11 `libcurl` transport (`azure.transport`), `azure.identity`, bounded retry and exact-origin `nextLink` pagination in `azure.core`, local mock HTTP vertical slice.
* **Phase 2 (Done):** XML, binary body, and ARM LRO support; deterministic codegen for all four P0 packages (`azure.resources`, `azure.storage.blob`, `azure.storage.queue`, `azure.keyvault.secrets`, 24 operations total) plus runnable examples.
* **Phase 3 (Done):** Offline validation across Distilled PR #4025 differential oracle, Microsoft REST API fixtures, live local Azurite 3.38.0 HTTPS + Basic OAuth, and negative/security/ASan/UBSan matrix.
* **Phase 4 (Done):** Turnkey live-test provisioning, smoke, cleanup, and inventory scripts with SKU/subscription allowlists, `BLOOD_AZURE_LIVE_TESTS=1` guards, offline stub-`az` dry-run verification, docs, and offline CI.
* **Phase 5 (Pending Owner Approval):** Live Azure validation against a dedicated free-trial subscription using `conformance/live/README.md`.
* **Phase 6 (Pending Phase 5):** Tag and publish `v0.1.0` (experimental) with captured live validation summary and any Azure-specific findings.

## Post-v0.1.0 Candidates (P1 / P2)

* **Identity:** Managed Identity (IMDS / App Service / Container Apps), Workload Identity Federation, `DefaultAzureCredential` chain.
* **Storage:** Chunked block-blob staging (`PutBlock` / `PutBlockList`), streaming uploads/downloads, Storage Table service, SAS URL support.
* **Key Vault:** Keys and Certificates data-plane packages, soft-delete recovery and purge helpers.
* **Control Plane (P1):** `azure.authorization` (RBAC role assignments), `azure.storage.mgmt`, `azure.keyvault.mgmt`.
* **Codegen:** Support for OpenAPI `allOf` composition, discriminated polymorphic unions, and automated spec drift checks.
* **Tooling & Platforms:** Native macOS arm64 CI verification, Windows x86-64 support once Blood Windows builds stabilize.
