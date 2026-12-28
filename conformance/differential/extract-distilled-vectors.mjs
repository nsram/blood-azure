#!/usr/bin/env node
// Extracts Distilled PR #4025 (cd951589d8b6c27a64d92b9e7cb2d8dc83332161) wire expectations
// for our 24 P0 Azure operations into conformance/differential/vectors/distilled-oracle.json.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const distilledBase = path.join(root, ".upstream-cache/distilled/packages/azure/src/services");
const outPath = path.join(root, "conformance/differential/vectors/distilled-oracle.json");

function parseDistilledService(file) {
  const txt = fs.readFileSync(path.join(distilledBase, file), "utf8");
  const out = new Map();
  const re = /S\.Struct\(\{([\s\S]*?)\}\)\.pipe\([\s\S]*?T\.Http\(\{([\s\S]*?)\}\)[\s\S]*?\.annotate\(\{\s*identifier:\s*"([^"]+)"\s*\}\)/g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const [, fields, httpBlock, id] = m;
    const method = (httpBlock.match(/method:\s*"([^"]+)"/) || [])[1] || null;
    const uri = (httpBlock.match(/uri:\s*"([^"]+)"/) || [])[1] || null;
    const apiVersion = (httpBlock.match(/apiVersion:\s*"([^"]+)"/) || [])[1] || null;
    const apiVersionHeader = (httpBlock.match(/apiVersionHeader:\s*"([^"]+)"/) || [])[1] || null;
    const audience = (httpBlock.match(/audience:\s*"([^"]+)"/) || [])[1] || null;
    const nextLink = (httpBlock.match(/nextLink:\s*"([^"]+)"/) || [])[1] || null;
    const xmlRoot = (httpBlock.match(/xmlRoot:\s*"([^"]+)"/) || [])[1] || null;
    const fixedQuery = {};
    const qBlock = httpBlock.match(/query:\s*\{([^}]+)\}/);
    if (qBlock) {
      for (const qm of qBlock[1].matchAll(/([\w-]+)\s*:\s*"([^"]+)"/g)) {
        fixedQuery[qm[1]] = qm[2];
      }
    }
    const fixedHeaders = {};
    const hBlock = httpBlock.match(/headers:\s*\{([^}]+)\}/);
    if (hBlock) {
      for (const hm of hBlock[1].matchAll(/["']?([\w-]+)["']?\s*:\s*"([^"]+)"/g)) {
        fixedHeaders[hm[1].toLowerCase()] = hm[2];
      }
    }
    out.set(id, {
      distilledRequestId: id,
      method,
      uri,
      apiVersion,
      apiVersionHeader,
      audience,
      nextLink,
      xmlRoot,
      fixedQuery,
      fixedHeaders,
    });
  }
  return out;
}

const dRes = parseDistilledService("resources.ts");
const dBlob = parseDistilledService("storage-blob.ts");
const dQueue = parseDistilledService("storage-queue.ts");
const dKv = parseDistilledService("keyvault-secrets.ts");

function entry(spec) {
  const src = spec.distilledMap ? spec.distilledMap.get(spec.distilledId) : null;
  if (spec.distilledId && !src) {
    throw new Error(`Missing Distilled definition for ${spec.distilledId}`);
  }
  return {
    service: spec.service,
    operationId: spec.operationId,
    bloodFn: spec.bloodFn,
    distilledStatus: src ? "present" : "omitted_in_distilled",
    distilledRequestId: spec.distilledId || null,
    expectedMethod: src ? src.method : spec.msMethod,
    expectedPath: spec.expectedPath,
    expectedFixedQuery: src ? src.fixedQuery : (spec.expectedFixedQuery || {}),
    expectedExtraQuery: spec.expectedExtraQuery || {},
    expectedFixedHeaders: src ? src.fixedHeaders : (spec.expectedFixedHeaders || {}),
    expectedBodyContains: spec.expectedBodyContains || [],
    apiVersionLocation: spec.apiVersionLocation,
    distilledApiVersion: src ? src.apiVersion : null,
    bloodApiVersion: spec.bloodApiVersion,
    expectedAudience: (src && src.audience) || spec.expectedAudience,
    expectedXmlRoot: src ? src.xmlRoot : null,
    expectedNextLink: src ? src.nextLink : null,
    documentedDivergence: spec.documentedDivergence || null,
  };
}

const operations = [
  // azure.resources (6 ops)
  entry({
    service: "azure.resources",
    operationId: "ResourceGroups_List",
    bloodFn: "list_resource_groups",
    distilledMap: dRes,
    distilledId: "ListResourceGroupsRequest",
    expectedPath: "/subscriptions/sub-1/resourcegroups",
    expectedExtraQuery: { "$filter": "tagName eq 'env'", "$top": "10" },
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
  }),
  entry({
    service: "azure.resources",
    operationId: "ResourceGroups_Get",
    bloodFn: "get_resource_group",
    distilledMap: dRes,
    distilledId: "GetResourceGroupRequest",
    expectedPath: "/subscriptions/sub-1/resourcegroups/rg-demo",
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
  }),
  entry({
    service: "azure.resources",
    operationId: "ResourceGroups_CreateOrUpdate",
    bloodFn: "create_or_update_resource_group",
    distilledMap: dRes,
    distilledId: "ResourceGroupsCreateOrUpdateRequest",
    expectedPath: "/subscriptions/sub-1/resourcegroups/rg-demo",
    expectedBodyContains: ['"location":"eastus"'],
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
  }),
  entry({
    service: "azure.resources",
    operationId: "ResourceGroups_Delete",
    bloodFn: "delete_resource_group",
    distilledMap: dRes,
    distilledId: "DeleteResourceGroupRequest",
    expectedPath: "/subscriptions/sub-1/resourcegroups/rg-demo",
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
  }),
  entry({
    service: "azure.resources",
    operationId: "ResourceGroups_CheckExistence",
    bloodFn: "check_resource_group_existence",
    distilledMap: null,
    distilledId: null,
    msMethod: "HEAD",
    expectedPath: "/subscriptions/sub-1/resourcegroups/rg-demo",
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
    documentedDivergence:
      "Distilled packages/azure/src/services/resources.ts omits ResourceGroups_CheckExistence (HEAD 204/404). blood-azure follows Microsoft's authoritative 2025-04-01 resources.json specification.",
  }),
  entry({
    service: "azure.resources",
    operationId: "Resources_ListByResourceGroup",
    bloodFn: "list_resources_by_resource_group",
    distilledMap: dRes,
    distilledId: "ListResourceByResourceGroupRequest",
    expectedPath: "/subscriptions/sub-1/resourcegroups/rg-demo/resources",
    expectedExtraQuery: { "$top": "5" },
    apiVersionLocation: "query",
    bloodApiVersion: "2025-04-01",
    expectedAudience: "https://management.azure.com/.default",
  }),

  // azure.storage.blob (7 ops)
  entry({
    service: "azure.storage.blob",
    operationId: "Container_Create",
    bloodFn: "create_container",
    distilledMap: dBlob,
    distilledId: "CreateContainerRequest",
    expectedPath: "/mycontainer",
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04 for Azure GA and Azurite 3.38.0 compatibility.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "Container_Delete",
    bloodFn: "delete_container",
    distilledMap: dBlob,
    distilledId: "DeleteContainerRequest",
    expectedPath: "/mycontainer",
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "Service_ListContainersSegment",
    bloodFn: "list_containers",
    distilledMap: dBlob,
    distilledId: "ListServiceContainersSegmentRequest",
    expectedPath: "/",
    expectedExtraQuery: { prefix: "app-", maxresults: "10" },
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "BlockBlob_Upload",
    bloodFn: "upload_blob",
    distilledMap: dBlob,
    distilledId: "UploadBlockBlobRequest",
    expectedPath: "/mycontainer/hello.bin",
    expectedBodyContains: ["hello-blob"],
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "Blob_Download",
    bloodFn: "download_blob",
    distilledMap: dBlob,
    distilledId: "DownloadBlobRequest",
    expectedPath: "/mycontainer/hello.bin",
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "Blob_Delete",
    bloodFn: "delete_blob",
    distilledMap: dBlob,
    distilledId: "DeleteBlobRequest",
    expectedPath: "/mycontainer/hello.bin",
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),
  entry({
    service: "azure.storage.blob",
    operationId: "Container_ListBlobFlatSegment",
    bloodFn: "list_blobs",
    distilledMap: dBlob,
    distilledId: "ListContainerBlobFlatSegmentRequest",
    expectedPath: "/mycontainer",
    expectedExtraQuery: { prefix: "logs/", maxresults: "20" },
    apiVersionLocation: "header",
    bloodApiVersion: "2024-08-04",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2027-03-07; blood-azure pins Microsoft GA stable 2024-08-04.",
  }),

  // azure.storage.queue (7 ops)
  entry({
    service: "azure.storage.queue",
    operationId: "Queue_Create",
    bloodFn: "create_queue",
    distilledMap: dQueue,
    distilledId: "CreateQueueRequest",
    expectedPath: "/jobs",
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "Queue_Delete",
    bloodFn: "delete_queue",
    distilledMap: dQueue,
    distilledId: "DeleteQueueRequest",
    expectedPath: "/jobs",
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "Service_ListQueuesSegment",
    bloodFn: "list_queues",
    distilledMap: dQueue,
    distilledId: "ListServiceQueuesSegmentRequest",
    expectedPath: "/",
    expectedExtraQuery: { prefix: "job-", maxresults: "10" },
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "Messages_Enqueue",
    bloodFn: "enqueue_message",
    distilledMap: dQueue,
    distilledId: "MessagesEnqueueRequest",
    expectedPath: "/jobs/messages",
    expectedExtraQuery: { visibilitytimeout: "5", messagettl: "600" },
    expectedBodyContains: ["<QueueMessage><MessageText>", "&lt;hello&gt; &amp; &quot;world&quot;"],
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "Messages_Dequeue",
    bloodFn: "dequeue_messages",
    distilledMap: dQueue,
    distilledId: "MessagesDequeueRequest",
    expectedPath: "/jobs/messages",
    expectedExtraQuery: { numofmessages: "2", visibilitytimeout: "30" },
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "Messages_Peek",
    bloodFn: "peek_messages",
    distilledMap: dQueue,
    distilledId: "MessagesPeekRequest",
    expectedPath: "/jobs/messages",
    expectedExtraQuery: { numofmessages: "2" },
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),
  entry({
    service: "azure.storage.queue",
    operationId: "MessageId_Delete",
    bloodFn: "delete_message",
    distilledMap: dQueue,
    distilledId: "DeleteMessageIdRequest",
    expectedPath: "/jobs/messages/msg-1",
    expectedExtraQuery: { popreceipt: "pop-abc" },
    apiVersionLocation: "header",
    bloodApiVersion: "2018-03-28",
    expectedAudience: "https://storage.azure.com/.default",
    documentedDivergence:
      "API version: Distilled uses preview x-ms-version 2026-04-06; blood-azure pins Microsoft stable 2018-03-28.",
  }),

  // azure.keyvault.secrets (4 ops)
  entry({
    service: "azure.keyvault.secrets",
    operationId: "SetSecret",
    bloodFn: "set_secret",
    distilledMap: dKv,
    distilledId: "SetSecretRequest",
    expectedPath: "/secrets/db-pass",
    expectedBodyContains: ['"value":"s3cr3t"', '"contentType":"text/plain"'],
    apiVersionLocation: "query",
    bloodApiVersion: "7.5",
    expectedAudience: "https://vault.azure.net/.default",
    documentedDivergence:
      "API version: Distilled uses 2026-04-01; blood-azure pins Microsoft GA stable 7.5.",
  }),
  entry({
    service: "azure.keyvault.secrets",
    operationId: "GetSecret",
    bloodFn: "get_secret",
    distilledMap: dKv,
    distilledId: "GetSecretRequest",
    expectedPath: "/secrets/db-pass/v1",
    apiVersionLocation: "query",
    bloodApiVersion: "7.5",
    expectedAudience: "https://vault.azure.net/.default",
    documentedDivergence:
      "API version: Distilled uses 2026-04-01; blood-azure pins Microsoft GA stable 7.5.",
  }),
  entry({
    service: "azure.keyvault.secrets",
    operationId: "GetSecrets",
    bloodFn: "get_secrets",
    distilledMap: dKv,
    distilledId: "GetSecretsRequest",
    expectedPath: "/secrets",
    expectedExtraQuery: { maxresults: "25" },
    apiVersionLocation: "query",
    bloodApiVersion: "7.5",
    expectedAudience: "https://vault.azure.net/.default",
    documentedDivergence:
      "API version: Distilled uses 2026-04-01; blood-azure pins Microsoft GA stable 7.5.",
  }),
  entry({
    service: "azure.keyvault.secrets",
    operationId: "DeleteSecret",
    bloodFn: "delete_secret",
    distilledMap: dKv,
    distilledId: "DeleteSecretRequest",
    expectedPath: "/secrets/db-pass",
    apiVersionLocation: "query",
    bloodApiVersion: "7.5",
    expectedAudience: "https://vault.azure.net/.default",
    documentedDivergence:
      "API version: Distilled uses 2026-04-01; blood-azure pins Microsoft GA stable 7.5.",
  }),
];

const doc = {
  oracleSource: "alchemy-run/distilled PR #4025",
  distilledCommit: "cd951589d8b6c27a64d92b9e7cb2d8dc83332161",
  microsoftSpecsCommit: "699b1cecd72ba8c3fb61586603b1225b0abfcb20",
  operationCount: operations.length,
  operations,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");
console.log(`Wrote ${operations.length} Distilled oracle vectors to ${path.relative(root, outPath)}`);
