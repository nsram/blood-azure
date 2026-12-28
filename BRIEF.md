Here is a self-contained revised brief for ASTRA. I have emphasized cost minimization, architectural simplicity, native Blood features, reproducibility, and live Azure validation.

One important discovery: Distilled already has a Blood code generator and offline comparison framework. Reusing these selectively could save substantial development time. However, their independent extraction and compatibility with newer Blood versions still need to be tested. GitHub

blood-azure: Project Motivation, Architecture and Implementation Roadmap

Revised: December 26, 2026
Target release: v0.1.0
License: Apache-2.0
Target platform: macOS ARM64 and Linux x86-64
Target Azure expenditure: $0 out of pocket

1. Motivation

Build a standalone, idiomatic, effect-native Microsoft Azure SDK for the Blood programming language.

The project has four objectives:

* Fill an important gap in the emerging Blood ecosystem, complementing blood-aws.
* Demonstrate Blood’s suitability for cloud infrastructure, distributed systems and enterprise software.
* Exercise Blood’s advanced language features, particularly effects, layers, typed failures, compile-time derivation and dependency injection.
* Deliver a small, maintainable SDK with reproducible conformance testing and documented validation against real Azure endpoints.

This is not an attempt to reproduce Microsoft’s entire Azure SDK ecosystem in the first release.

Prioritize correctness, architectural quality, maintainability and developer experience over the number of supported services.

2. Reference repositories

A. blood-aws — architectural blueprint

https://github.com/guizmaii-opensource/blood-aws

Study:

* Package and workspace organization.
* Effect-based service interfaces and composable layers.
* Unified errors and service-specific error decoding.
* Native C transport integration.
* Compile-time client derivation.
* Deterministic code generation.
* Selectively checked-in service packages.
* Conformance testing and sanitizers.
* Public API compatibility practices.

Reuse suitable patterns and, where appropriate, licensed code. Avoid copying AWS-specific authentication, endpoint rules or protocol machinery unnecessarily.

B. Distilled — upstream models, generator and conformance oracle

https://github.com/alchemy-run/distilled

Blood implementation PR:

https://github.com/alchemy-run/distilled/pull/4025

Investigate the following paths at the pinned upstream revision:

* packages/azure/patches/
* packages/dev/src/codegen/blood*.ts
* scripts/generate-blood.ts
* scripts/compare-blood.ts
* blood/core/
* Azure-specific credential and protocol helpers.

The PR already demonstrates extensive offline comparisons between TypeScript and Blood SDK implementations.

Prefer extracting and adapting the existing Azure-specific generator and comparison machinery over writing everything from scratch.

However:

* Treat Distilled as a build-time dependency or upstream source, not a runtime dependency.
* Do not import all 175 provider SDKs.
* Do not assume the PR’s generated code compiles under the current Blood release.
* Do not assume its general conformance statistics establish Azure-specific correctness.
* Record all borrowed code, upstream commits, modifications and licenses.

C. Microsoft — authoritative specification

https://github.com/Azure/azure-rest-api-specs

https://learn.microsoft.com/en-us/rest/api/azure/

https://azure.github.io/azure-sdk/general_design.html

https://azure.github.io/azure-sdk/general_azurecore.html

https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md

Microsoft’s documentation and actual Azure behavior take precedence when they disagree with Distilled.

D. Blood language

https://blood-lang.org/

https://github.com/anomalyco/blood

https://github.com/anomalyco/blood/releases

Read the official Blood skill and current documentation before implementation.

Start with Blood 0.0.23 as the known baseline, but evaluate whether a newer stable-enough release resolves relevant compiler or runtime limitations.

Pin the selected version. Do not continuously chase compiler updates during development.

3. Cost constraints

The project must remain local-first.

Financial targets

Category	Target
Local development	$0
Offline testing	$0
Storage emulation	$0
Public repository CI using standard free runners	$0
Live Azure consumption before credits	Under $10
Actual Azure expenditure	$0
Persistent cloud infrastructure	$0

The $10 consumption target is an internal planning target, not an Azure-enforced spending limit.

Do not:

* Activate the Azure trial prematurely.
* Provision cloud resources during ordinary development.
* Purchase software or infrastructure.
* Enable paid Azure services unnecessarily.
* Automatically upgrade the subscription.
* Run live Azure tests on every commit.
* Consume substantial AI-agent resources regenerating unchanged code or repeatedly analyzing the entire upstream monorepo.

Any action that could incur actual financial charges requires explicit owner approval.

4. Initial service coverage

P0 — v0.1.0

Implement four service clients and a shared identity package.

Package	Purpose
azure.identity	OAuth2 credentials and token management
azure.resources	ARM resource group and resource operations
azure.storage.blob	Blob and container operations
azure.storage.queue	Queue and message operations
azure.keyvault.secrets	Secret creation, retrieval and listing

Identity is shared infrastructure, rather than one of the four service clients.

These services collectively exercise:

* Control-plane and data-plane authentication.
* REST/JSON and XML protocols.
* Binary request and response bodies.
* Pagination and continuation tokens.
* Long-running operations.
* Typed service errors.
* Retry and throttling behavior.
* Real Azure role-based access control.

Include a minimal Storage Account management operation if required for meaningful LRO testing.

P1 — after v0.1.0

* Azure Table Storage.
* Cosmos DB.
* Azure Storage management.
* Azure OpenAI inference.

Azure OpenAI is strategically important for AI applications but should initially use offline fixtures rather than billable inference.

P2 — future expansion

* Container Apps.
* Service Bus.
* Event Hubs.
* Functions.
* Compute.
* Additional management-plane services.

Defer AKS, virtual machines and other infrastructure-heavy services until there is demonstrated demand.

5. Proposed repository structure

blood-azure/
├── README.md
├── LICENSE
├── NOTICE
├── AGENTS.md
├── CHANGELOG.md
├── ROADMAP.md
├── UPSTREAM.md
├── azure/
│   ├── core/
│   ├── transport/
│   ├── identity/
│   ├── resources/
│   ├── storage/
│   │   ├── blob/
│   │   └── queue/
│   └── keyvault/
│       └── secrets/
├── codegen/
├── specs/
│   ├── manifests/
│   └── ir/
├── conformance/
│   ├── fixtures/
│   ├── differential/
│   ├── emulator/
│   └── live/
├── examples/
├── scripts/
├── docs/
│   ├── architecture.md
│   ├── design-decisions.md
│   ├── cost-control.md
│   ├── test-results.md
│   └── limitations.md
└── .github/workflows/

Adapt the actual package layout to Blood’s supported workspace and dependency conventions.

Keep workspace membership small and avoid requiring users to load every service package.

6. Technical architecture

6.1 Transport

Evaluate a minimal libcurl-backed C FFI transport.

https://curl.se/libcurl/

https://curl.se/libcurl/c/

Use a maintained TLS backend with certificate and hostname verification enabled.

Requirements:

* HTTP request and response headers.
* Binary request and response bodies.
* Connection and request timeouts.
* Resource cleanup.
* Bounded response buffering or streaming where appropriate.
* Explicit error propagation.
* Secure certificate validation.

Avoid implementing TLS, cryptography or a complete HTTP stack from scratch.

Keep the transport interface independent of its concrete implementation, so future audited Blood networking implementations can replace the C backend.

6.2 Identity

Initially implement:

* Injectable TokenCredential interface.
* Static or fake credentials for offline tests.
* Azure CLI credentials for developer authentication.
* Client-secret credentials for service principals.
* Expiry-aware, scope-aware token caching.

Defer the full DefaultAzureCredential chain, managed identity and workload identity federation.

Use distinct token audiences:

Service	OAuth scope for public Azure
ARM	https://management.azure.com/.default
Storage	https://storage.azure.com/.default
Key Vault	https://vault.azure.net/.default
Azure OpenAI	https://cognitiveservices.azure.com/.default
Cosmos DB	https://cosmos.azure.com/.default

Verify scopes against the selected service documentation.

References:

https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow

https://learn.microsoft.com/en-us/cli/azure/account

https://learn.microsoft.com/en-us/cli/azure/create-an-azure-service-principal-azure-cli

Never log tokens, authorization headers or client secrets.

6.3 Effects and layers

Use idiomatic Blood constructs to provide interchangeable implementations of:

* Transport.
* Credentials.
* Request execution.
* Retry policy.
* Clock and sleeping.
* Randomness.
* Service clients.

Conceptual execution pipeline:

Generated service client
        ↓
Request serialization
        ↓
Azure request policy
        ↓
Authentication and retry policies
        ↓
HTTP transport
        ↓
Response and error decoding

Confirm syntax and semantics against the pinned Blood compiler.

Avoid introducing abstractions merely to demonstrate language features. Each abstraction should improve testing, correctness or maintainability.

6.4 Errors

Provide a unified Azure error model covering:

* Transport failures.
* Authentication failures.
* HTTP and service errors.
* Serialization failures.
* Throttling.
* Timeouts and cancellation.
* Long-running operation failures.

Preserve Azure error codes, HTTP status, request identifiers and safe diagnostic information.

Provide typed service-specific error decoding where useful.

6.5 Pagination

Support:

* ARM nextLink.
* Storage continuation markers.
* Service-specific continuation tokens.
* Lazy iteration where supported.

Preserve service-provided continuation URLs and tokens.

Validate continuation destinations before forwarding bearer tokens to prevent credential leakage across untrusted hosts.

6.6 Long-running operations

Reference:

https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/async-operations

Handle applicable service-specific combinations of:

* Azure-AsyncOperation
* Operation-Location
* Location
* Retry-After
* provisioningState

Support terminal success, failure, cancellation, polling deadlines and bounded retries.

Do not assume that every HTTP 201 or 202 response requires the same polling procedure.

6.7 Retry policy

Implement bounded retries with exponential backoff and jitter.

Respect applicable Azure retry headers.

Distinguish safe, idempotent operations from operations that could produce duplicate side effects.

Use fake clocks and deterministic randomness for testing.

7. Code generation strategy

Do not start by building a comprehensive OpenAPI compiler.

First evaluate whether Distilled’s existing Blood generator can be adapted with modest changes.

Preferred pipeline:

Microsoft Azure specifications
             ↓
Distilled Azure patches and normalization
             ↓
Compact, versioned Azure intermediate representation
             ↓
Blood code generator
             ↓
Generated service packages
             ↓
Compilation and conformance testing

The intermediate representation should retain:

* Service and API version.
* HTTP method and endpoint.
* Path, query and header parameters.
* Request and response schemas.
* Authentication scope.
* Content types.
* Error schemas.
* Pagination metadata.
* Long-running operation metadata.
* Relevant x-ms extensions.

Explicitly identify unsupported constructs.

Use one stable API version per service initially, compatible with the selected testing environment.

Generator implementation decision

For the first release, reusing the existing TypeScript generator is acceptable if it materially reduces development time.

A pure-Blood generator remains a desirable subsequent milestone, not a prerequisite for initial SDK functionality.

The runtime and generated clients should be Blood-native, except for explicitly justified native bindings.

Generation must be deterministic. Regenerating from identical inputs must produce identical output.

8. Implementation phases

Phase 0 — Feasibility and upstream audit

No Azure account required.

Tasks:

1. Inspect the existing project state, if any.
2. Read the upstream repositories and official Blood documentation.
3. Pin upstream commits and compiler versions.
4. Identify reusable Azure models, patches and generator components.
5. Extract a single ARM operation into a minimal IR.
6. Generate or adapt a compiling Blood client.
7. Run at least one offline request/response comparison.

Deliverables:

* UPSTREAM.md
* Initial architecture document.
* Working proof of concept.
* Dependency and licensing inventory.
* Recommendation on generator and transport choices.

Exit criterion: one Azure operation compiles and passes an offline wire-level test.

If extraction becomes disproportionately difficult, document the blocker and use a narrowly scoped independent extractor.

Phase 1 — Minimal runtime and vertical slice

Implement the smallest complete request pipeline.

Include transport, injectable credentials, serialization, response decoding and error handling.

Use one ARM operation as the initial end-to-end vertical slice.

Add retry, pagination and LRO support incrementally as required by actual operations.

Exit criterion: a generated ARM client executes successfully against a local mock HTTP server.

Phase 2 — Core service generation

Generate and compile the four P0 service clients.

Implement only the protocol features required by those services.

Provide runnable examples for:

* Listing resource groups.
* Uploading and downloading a blob.
* Sending and receiving a queue message.
* Setting and retrieving a Key Vault secret.

Exit criterion: all initial packages compile independently and their representative operations pass offline tests.

Phase 3 — Offline validation

Use three independent testing sources.

Distilled differential testing

Adapt scripts/compare-blood.ts or extract reusable fixtures.

Compare:

* HTTP methods and URLs.
* Query parameters and headers.
* Serialized request bodies.
* Response decoding.
* Error mapping.
* Pagination.

Microsoft examples

Validate against documented Azure REST examples. Do not rely exclusively on Distilled as an oracle.

Azurite emulator

https://github.com/Azure/Azurite

https://learn.microsoft.com/en-us/azure/storage/common/storage-use-azurite

https://learn.microsoft.com/en-us/azure/storage/common/storage-install-azurite

Run Blob and Queue integration tests locally.

Azurite’s basic OAuth mode requires HTTPS and does not verify token signatures or real Azure permissions. It cannot substitute for live authentication and RBAC testing.

Prefer emulator-only credentials and locally trusted test certificates. Never send real Azure tokens to local emulators unnecessarily.

Additional tests:

* Malformed JSON and XML.
* Empty responses.
* Binary data.
* HTTP 401, 403, 404, 409, 429 and 5xx.
* Token expiry.
* Retry exhaustion.
* Malicious continuation URLs.
* Polling failure and timeout.
* Native transport memory safety.
* Deterministic regeneration.

Exit criterion: all supported operations have documented test coverage, with no unexplained conformance mismatches.

Phase 4 — Azure live-test preparation

Still do not activate Azure.

Prepare:

* Resource provisioning script.
* Live smoke-test script.
* Resource cleanup script.
* Resource inventory and verification script.
* Explicit subscription and SKU allowlists.
* Expected consumption estimates.
* Manual integration-test instructions.

Use Azure CLI as an independent bootstrap mechanism and reference implementation, rather than depending exclusively on the SDK being tested.

Require explicit opt-in for live tests, for example:

BLOOD_AZURE_LIVE_TESTS=1

Verify the intended subscription and test resource group before performing any write or delete operation.

Exit criterion: the owner can activate Azure and immediately execute a controlled live-test campaign.

Phase 5 — Live Azure validation

Activate the trial only after receiving owner approval.

Official references:

https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account

https://azure.microsoft.com/en-us/pricing/free-services/

https://learn.microsoft.com/en-us/azure/billing/billing-spending-limit

https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets

Microsoft currently offers eligible new customers $200 in credit for 30 days, with spending protection.

Use one dedicated subscription and a uniquely named test resource group.

Live-test sequence:

1. Azure CLI authentication.
2. ARM token acquisition.
3. Resource group CRUD.
4. Standard LRS Storage Account provisioning.
5. Management-plane LRO validation.
6. Blob data-plane CRUD.
7. Queue message operations.
8. Standard Key Vault secret operations.
9. Service principal authentication, subject to tenant permissions.
10. RBAC and error behavior.
11. Cleanup and resource inventory verification.

Use tiny datasets and minimal request volumes.

Schedule the entire campaign within the trial period, preferably concentrated into a few testing sessions.

Capture sanitized request/response evidence for reproducibility.

Document any Azure-specific behavior not reproduced by Azurite or Distilled.

Phase 6 — Release v0.1.0

Publish:

* SDK source and generated packages.
* Installation guide.
* API examples.
* Architecture document.
* Supported operation inventory.
* Reproducibility instructions.
* Offline conformance results.
* Live Azure validation results.
* Security and implementation limitations.
* Upstream attribution.
* Future roadmap.

Label the SDK experimental until its security and reliability have received adequate independent review.

Do not claim production readiness solely on the basis of smoke tests.

9. Azure cost controls

Mandatory safeguards:

* Retain the Azure trial spending limit.
* Do not upgrade to Pay-As-You-Go without approval.
* Configure budget notifications at $5 and $10 if supported by the subscription.
* Remember that budget notifications are not spending caps and billing data can be delayed.
* Use Standard LRS storage and Standard Key Vault.
* Avoid premium storage, managed HSMs, private endpoints and paid Defender plans.
* Avoid unnecessary diagnostic logging and Log Analytics workspaces.
* Do not provision VMs, AKS clusters, GPUs or databases for v0.1.0.
* Use one region.
* Set maximum test durations and request counts.
* Tag all resources with project and expiry identifiers.
* Delete test resources after each session.
* Verify deletion rather than assuming it succeeded.
* Remove temporary role assignments and credentials.
* Review soft-deleted Key Vault resources and any remaining recovery state.
* Do not store Azure credentials in GitHub or committed files.

No persistent cloud infrastructure is needed after testing.

10. Owner’s personal to-dos

Now — no expenditure

* [ ]	Confirm eligibility for the Azure free trial without activating it.
* [ ]	Create the blood-azure repository if it does not already exist.
* [ ]	Install Azure CLI locally if necessary.
* [ ]	Install or approve local Azurite installation.
* [ ]	Approve the initial service priorities and license.

Azure CLI installation for macOS:

https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-macos

When the bot completes offline development

* [ ]	Review the offline conformance report.
* [ ]	Review the proposed Azure resources and cost estimates.
* [ ]	Confirm that cleanup scripts have been tested.
* [ ]	Activate the Azure free account.
* [ ]	Complete interactive Azure login and MFA.
* [ ]	Approve necessary least-privilege role assignments.
* [ ]	Authorize the controlled live-test campaign.

After live testing

* [ ]	Review actual Azure consumption.
* [ ]	Verify that all billable resources are removed.
* [ ]	Remove temporary credentials and identities.
* [ ]	Decide whether to retain or cancel the subscription.
* [ ]	Review and approve the public release.

The bot should handle all feasible engineering work. Minimize unnecessary owner involvement.

11. Instructions for ASTRA

Work autonomously within the approved local development scope.

* Inspect existing work before creating new implementations.
* Preserve working code and tests.
* Use existing generators and libraries where they save substantial effort.
* Avoid unnecessary architectural rewrites.
* Prefer small, independently verifiable milestones.
* Cache upstream inputs and generated artifacts.
* Save Git checkpoints regularly.
* Maintain a concise progress document containing decisions, completed tasks, blockers and next steps.
* Record commands, compiler versions and test results.
* Measure workspace size, compilation time and generated source volume.
* Report compiler defects with minimal reproducible examples.
* Prepare upstream issue reports when warranted; obtain approval before publishing them.
* Do not invent benchmark numbers, test outcomes or successful live validation.
* Do not provision Azure resources until explicitly authorized.

When approaching an agent-usage limit, prioritize completing the current small milestone and preserving enough context for efficient continuation.

12. Success criteria

The initial project succeeds if it demonstrates:

* Four usable Azure service clients.
* Idiomatic, effect-native Blood architecture.
* Secure and replaceable native transport.
* Correct Azure identity and token handling.
* Deterministic code generation.
* Reproducible offline conformance.
* Documented live Azure interoperability.
* Small and independently usable service packages.
* Clear installation and development documentation.
* Zero out-of-pocket Azure expenditure, assuming trial eligibility.

The long-term goal is a credible foundation for an expanding Azure SDK and a compelling demonstration of Blood’s capabilities in real-world cloud and AI engineering.

Begin with Phase 0. Establish feasibility before expanding the implementation. Do not activate Azure yet.