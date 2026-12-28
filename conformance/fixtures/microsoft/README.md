# Official Microsoft Azure REST API Fixtures

All JSON fixtures in this directory are copied verbatim from `Azure/azure-rest-api-specs` at pinned commit `699b1cecd72ba8c3fb61586603b1225b0abfcb20` (MIT License):

- `CreateResourceGroup.json` <- `specification/resources/resource-manager/Microsoft.Resources/resources/stable/2025-04-01/examples/CreateResourceGroup.json`
- `SetSecret-example.json` <- `specification/keyvault/data-plane/Secrets/stable/7.5/examples/SetSecret-example.json`
- `GetSecret-example.json` <- `specification/keyvault/data-plane/Secrets/stable/7.5/examples/GetSecret-example.json`
- `GetSecrets-example.json` <- `specification/keyvault/data-plane/Secrets/stable/7.5/examples/GetSecrets-example.json`
- `DeleteSecret-example.json` <- `specification/keyvault/data-plane/Secrets/stable/7.5/examples/DeleteSecret-example.json`

For Azure Storage Blob (`2024-08-04`) and Queue (`2018-03-28`), `azure-rest-api-specs` does not ship separate `examples/` files; those operations are validated in `conformance/microsoft_fixtures_tests.blood` against Microsoft's documented Storage REST XML response shapes and live against Microsoft's official Azurite `3.38.0` emulator in `conformance/emulator/`.

## Real Bug Caught by Microsoft Fixtures

Microsoft's official `GetSecrets-example.json` contains a `nextLink` with an explicit default HTTPS port (`https://myvault.vault.azure.net:443/secrets?...`). Validating against this fixture caught a real origin-normalization bug in `azure.core.parse_origin`, which previously compared raw authority strings and rejected `:443` against an implicit-port `https://myvault.vault.azure.net` endpoint. `parse_origin` now normalizes default ports (`:443` for `https`, `:80` for `http`) per RFC 6454 while still rejecting non-default port mismatches, untrusted hosts, and scheme downgrades.
