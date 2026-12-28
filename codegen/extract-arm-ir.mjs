#!/usr/bin/env node
// Deterministically extracts a compact, versioned Azure IR for Phase 0 PoC
// from Microsoft's authoritative azure-rest-api-specs Microsoft.Resources Swagger.
//
// Usage: node codegen/extract-arm-ir.mjs

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SPEC_COMMIT = "699b1cecd72ba8c3fb61586603b1225b0abfcb20";
const SPEC_REL_PATH =
  "specification/resources/resource-manager/Microsoft.Resources/resources/stable/2025-04-01/resources.json";
const SPEC_PATH = resolve(".upstream-cache/azure-rest-api-specs", SPEC_REL_PATH);
const OUT_PATH = resolve("specs/ir/azure-resources-poc.ir.json");

const spec = JSON.parse(readFileSync(SPEC_PATH, "utf8"));
const apiVersion = spec.info.version;

function assertOp(pathKey, method) {
  const pathObj = spec.paths[pathKey];
  if (!pathObj || !pathObj[method]) {
    throw new Error(`Missing operation ${method.toUpperCase()} ${pathKey} in ${SPEC_REL_PATH}`);
  }
  return pathObj[method];
}

const rgList = assertOp("/subscriptions/{subscriptionId}/resourcegroups", "get");
const rgGet = assertOp("/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "get");

// Resolve $ref parameters from common-types v3 (known ARM standard params)
function normalizeParam(p) {
  if (p.$ref) {
    if (p.$ref.endsWith("/ApiVersionParameter")) {
      return {
        name: "api-version",
        in: "query",
        required: true,
        type: "string",
        constantValue: apiVersion,
        description: "The API version to use for this operation.",
      };
    }
    if (p.$ref.endsWith("/SubscriptionIdParameter")) {
      return {
        name: "subscriptionId",
        in: "path",
        required: true,
        type: "string",
        description: "The ID of the target subscription.",
      };
    }
    throw new Error(`Unsupported parameter $ref: ${p.$ref}`);
  }
  return {
    name: p.name,
    in: p.in,
    required: Boolean(p.required),
    type: p.type === "integer" ? "i32" : "string",
    description: (p.description || "").replace(/<br\s*\/?>/gi, " ").trim(),
  };
}

function extractOperation(pathTemplate, httpMethod, op) {
  const params = (op.parameters || []).map(normalizeParam);
  const pagination = op["x-ms-pageable"]
    ? {
        kind: "armNextLink",
        nextLinkField: op["x-ms-pageable"].nextLinkName || "nextLink",
        itemsField: "value",
      }
    : null;
  const lro = op["x-ms-long-running-operation"]
    ? {
        enabled: true,
        options: op["x-ms-long-running-operation-options"] || null,
      }
    : null;

  const successRef = op.responses?.["200"]?.schema?.$ref || "";
  const responseType = successRef.split("/").pop();
  const errorRef = op.responses?.default?.schema?.$ref || "";
  const errorType = errorRef.split("/").pop() || "CloudError";

  return {
    operationId: op.operationId,
    description: (op.description || "").trim(),
    httpMethod: httpMethod.toUpperCase(),
    pathTemplate,
    parameters: params,
    requestBody: null,
    responseContentType: "application/json",
    responseType,
    errorType,
    pagination,
    lro,
    idempotent: httpMethod.toLowerCase() === "get" || httpMethod.toLowerCase() === "head",
  };
}

// Compact, explicit schema definitions grounded in resources.json + common-types/v3 TrackedResource
const schemas = {
  ResourceGroupProperties: {
    kind: "struct",
    description: spec.definitions.ResourceGroupProperties.description,
    fields: [
      {
        name: "provisioning_state",
        wireName: "provisioningState",
        type: "string",
        required: false,
        readOnly: true,
        description: "The provisioning state.",
      },
    ],
  },
  ResourceGroup: {
    kind: "struct",
    description: spec.definitions.ResourceGroup.description,
    fields: [
      {
        name: "id",
        wireName: "id",
        type: "string",
        required: false,
        readOnly: true,
        description: "The ID of the resource group.",
      },
      {
        name: "name",
        wireName: "name",
        type: "string",
        required: false,
        readOnly: true,
        description: "The name of the resource group.",
      },
      {
        name: "type_name",
        wireName: "type",
        type: "string",
        required: false,
        readOnly: true,
        description: "The type of the resource group.",
      },
      {
        name: "location",
        wireName: "location",
        type: "string",
        required: true,
        readOnly: false,
        description: "The location of the resource group.",
      },
      {
        name: "managed_by",
        wireName: "managedBy",
        type: "string",
        required: false,
        readOnly: false,
        description: "The ID of the resource that manages this resource group.",
      },
      {
        name: "tags",
        wireName: "tags",
        type: "map<string,string>",
        required: false,
        readOnly: false,
        description: "The tags attached to the resource group.",
      },
      {
        name: "properties",
        wireName: "properties",
        type: "ResourceGroupProperties",
        required: false,
        readOnly: false,
        description: "The resource group properties.",
      },
    ],
  },
  ResourceGroupListResult: {
    kind: "struct",
    description: spec.definitions.ResourceGroupListResult.description,
    fields: [
      {
        name: "value",
        wireName: "value",
        type: "array<ResourceGroup>",
        required: true,
        readOnly: false,
        description: "The ResourceGroup items on this page.",
      },
      {
        name: "next_link",
        wireName: "nextLink",
        type: "string",
        required: false,
        readOnly: false,
        description: "The link to the next page of items.",
      },
    ],
  },
};

const ir = {
  irVersion: "0.1.0",
  source: {
    repository: "https://github.com/Azure/azure-rest-api-specs",
    commit: SPEC_COMMIT,
    specPath: SPEC_REL_PATH,
    apiVersion,
  },
  service: {
    name: "azure.resources",
    namespace: "azure.resources",
    provider: "Microsoft.Resources",
    plane: "control-plane",
    defaultEndpoint: "https://management.azure.com",
    authScope: "https://management.azure.com/.default",
    protocol: "arm-rest-json",
  },
  errorSchema: {
    envelope: "CloudError",
    wireFormat: '{ "error": { "code": "...", "message": "...", "target": "..." } }',
    requestIdHeaders: ["x-ms-request-id", "x-ms-correlation-request-id"],
  },
  operations: [
    extractOperation("/subscriptions/{subscriptionId}/resourcegroups", "get", rgList),
    extractOperation("/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "get", rgGet),
  ],
  schemas,
  unsupportedConstructs: [
    "polymorphic allOf/discriminator inheritance hierarchies beyond TrackedResource flattening",
    "x-ms-long-running-operation polling loops (deferred to Phase 1/2)",
    "x-ms-parameterized-host multi-cloud endpoint templating",
    "OData query DSL type validation for $filter",
    "XML/binary data-plane protocols (deferred to Phase 2 Storage clients)",
  ],
};

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, JSON.stringify(ir, null, 2) + "\n", "utf8");
console.log(`Wrote ${OUT_PATH} (${ir.operations.length} operations, ${Object.keys(ir.schemas).length} schemas)`);
