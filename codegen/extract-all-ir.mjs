#!/usr/bin/env node
// Deterministically extracts compact, versioned Azure IR files for all four P0 services
// from Microsoft's pinned azure-rest-api-specs commit.
//
// Usage: node codegen/extract-all-ir.mjs

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SPEC_COMMIT = "699b1cecd72ba8c3fb61586603b1225b0abfcb20";
const SPEC_ROOT = resolve(".upstream-cache/azure-rest-api-specs");

function loadSpec(relPath) {
  const full = resolve(SPEC_ROOT, relPath);
  return { relPath, spec: JSON.parse(readFileSync(full, "utf8")) };
}

function assertOp(specObj, pathKey, method) {
  const allPaths = { ...(specObj.paths || {}), ...(specObj["x-ms-paths"] || {}) };
  const pathObj = allPaths[pathKey];
  if (!pathObj || !pathObj[method]) {
    throw new Error(`Missing operation ${method.toUpperCase()} ${pathKey}`);
  }
  return pathObj[method];
}

function cleanDoc(s) {
  return (s || "").replace(/<br\s*\/?>/gi, " ").replace(/\s+/g, " ").trim();
}

function writeIr(relOutPath, ir) {
  const full = resolve(relOutPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, JSON.stringify(ir, null, 2) + "\n", "utf8");
  console.log(`Wrote ${relOutPath} (${ir.operations.length} ops, apiVersion=${ir.service.apiVersion})`);
}

// ---------------------------------------------------------------------------
// 1. azure.resources (ARM, API version 2025-04-01)
// ---------------------------------------------------------------------------
{
  const { relPath, spec } = loadSpec(
    "specification/resources/resource-manager/Microsoft.Resources/resources/stable/2025-04-01/resources.json",
  );
  const apiVersion = spec.info.version;
  const rgList = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups", "get");
  const rgGet = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "get");
  const rgPut = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "put");
  const rgDel = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "delete");
  const rgHead = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}", "head");
  const resList = assertOp(spec, "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}/resources", "get");

  const ir = {
    irVersion: "0.2.0",
    protocol: "arm-json",
    source: {
      repo: "Azure/azure-rest-api-specs",
      commit: SPEC_COMMIT,
      specPath: relPath,
      apiVersion,
    },
    service: {
      name: "resources",
      packageName: "azure.resources",
      namespace: "azure.resources",
      title: "Microsoft.Resources",
      apiVersion,
      defaultEndpoint: "https://management.azure.com",
      defaultScope: "https://management.azure.com/.default",
    },
    schemas: {
      ResourceGroupProperties: {
        kind: "struct",
        json: true,
        description: cleanDoc(spec.definitions.ResourceGroupProperties.description),
        fields: [
          { name: "provisioning_state", wireName: "provisioningState", type: "string", required: false, description: "The provisioning state." },
        ],
      },
      ResourceGroup: {
        kind: "struct",
        json: true,
        description: cleanDoc(spec.definitions.ResourceGroup.description),
        fields: [
          { name: "id", wireName: "id", type: "string", required: false, description: "The ID of the resource group." },
          { name: "name", wireName: "name", type: "string", required: false, description: "The name of the resource group." },
          { name: "type_name", wireName: "type", type: "string", required: false, description: "The type of the resource group." },
          { name: "properties", wireName: "properties", type: "ResourceGroupProperties", required: false, description: "The resource group properties." },
          { name: "location", wireName: "location", type: "string", required: true, description: "The location of the resource group." },
          { name: "managed_by", wireName: "managedBy", type: "string", required: false, description: "The ID of the resource that manages this resource group." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "The tags attached to the resource group." },
        ],
      },
      ResourceGroupListResult: {
        kind: "struct",
        json: true,
        description: cleanDoc(spec.definitions.ResourceGroupListResult.description),
        fields: [
          { name: "value", wireName: "value", type: "array<ResourceGroup>", required: true, description: "An array of resource groups." },
          { name: "next_link", wireName: "nextLink", type: "string", required: false, description: "The URL to use for getting the next set of results." },
        ],
      },
      GenericResourceExpanded: {
        kind: "struct",
        json: true,
        description: "Resource information returned by Resources_ListByResourceGroup.",
        fields: [
          { name: "id", wireName: "id", type: "string", required: false, description: "Resource ID." },
          { name: "name", wireName: "name", type: "string", required: false, description: "Resource name." },
          { name: "type_name", wireName: "type", type: "string", required: false, description: "Resource type." },
          { name: "location", wireName: "location", type: "string", required: false, description: "Resource location." },
          { name: "kind", wireName: "kind", type: "string", required: false, description: "The kind of the resource." },
          { name: "managed_by", wireName: "managedBy", type: "string", required: false, description: "ID of the resource that manages this resource." },
          { name: "provisioning_state", wireName: "provisioningState", type: "string", required: false, description: "The provisioning state of the resource." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "Resource tags." },
        ],
      },
      ResourceListResult: {
        kind: "struct",
        json: true,
        description: cleanDoc(spec.definitions.ResourceListResult.description),
        fields: [
          { name: "value", wireName: "value", type: "array<GenericResourceExpanded>", required: true, description: "An array of resources." },
          { name: "next_link", wireName: "nextLink", type: "string", required: false, description: "The URL to use for getting the next set of results." },
        ],
      },
    },
    operations: [
      {
        operationId: rgList.operationId,
        fnName: "list_resource_groups",
        requestType: "ListResourceGroupsRequest",
        description: cleanDoc(rgList.description),
        httpMethod: "GET",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
          { name: "$filter", field: "filter", in: "query", required: false, type: "string" },
          { name: "$top", field: "top", in: "query", required: false, type: "i32" },
        ],
        responseKind: "json",
        responseType: "ResourceGroupListResult",
        pagination: { kind: "armNextLink", itemType: "ResourceGroup" },
      },
      {
        operationId: rgGet.operationId,
        fnName: "get_resource_group",
        requestType: "GetResourceGroupRequest",
        description: cleanDoc(rgGet.description),
        httpMethod: "GET",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "resourceGroupName", field: "resource_group_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        responseKind: "json",
        responseType: "ResourceGroup",
      },
      {
        operationId: rgPut.operationId,
        fnName: "create_or_update_resource_group",
        requestType: "CreateOrUpdateResourceGroupRequest",
        description: cleanDoc(rgPut.description),
        httpMethod: "PUT",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "resourceGroupName", field: "resource_group_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        bodyParam: { field: "body", type: "ResourceGroup", encoding: "json" },
        responseKind: "json",
        responseType: "ResourceGroup",
      },
      {
        operationId: rgDel.operationId,
        fnName: "delete_resource_group",
        requestType: "DeleteResourceGroupRequest",
        description: cleanDoc(rgDel.description),
        httpMethod: "DELETE",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "resourceGroupName", field: "resource_group_name", in: "path", required: true, type: "string" },
          { name: "forceDeletionTypes", field: "force_deletion_types", in: "query", required: false, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        responseKind: "lro",
        responseType: "azure.core.LroResult",
      },
      {
        operationId: rgHead.operationId,
        fnName: "check_resource_group_existence",
        requestType: "CheckResourceGroupExistenceRequest",
        description: cleanDoc(rgHead.description),
        httpMethod: "HEAD",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "resourceGroupName", field: "resource_group_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        responseKind: "headExists",
        responseType: "bool",
      },
      {
        operationId: resList.operationId,
        fnName: "list_resources_by_resource_group",
        requestType: "ListResourcesByResourceGroupRequest",
        description: cleanDoc(resList.description),
        httpMethod: "GET",
        pathTemplate: "/subscriptions/{subscriptionId}/resourcegroups/{resourceGroupName}/resources",
        parameters: [
          { name: "subscriptionId", field: "subscription_id", in: "path", required: true, type: "string" },
          { name: "resourceGroupName", field: "resource_group_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
          { name: "$filter", field: "filter", in: "query", required: false, type: "string" },
          { name: "$expand", field: "expand", in: "query", required: false, type: "string" },
          { name: "$top", field: "top", in: "query", required: false, type: "i32" },
        ],
        responseKind: "json",
        responseType: "ResourceListResult",
        pagination: { kind: "armNextLink", itemType: "GenericResourceExpanded" },
      },
    ],
  };

  writeIr("specs/ir/azure-resources.ir.json", ir);
}

// ---------------------------------------------------------------------------
// 2. azure.storage.blob (Storage Blob Data Plane, API version 2024-08-04)
// ---------------------------------------------------------------------------
{
  const { relPath, spec } = loadSpec(
    "specification/storage/data-plane/BlobStorage/stable/2024-08-04/blob.json",
  );
  const apiVersion = spec.info.version;
  const cCreate = assertOp(spec, "/{containerName}?restype=container", "put");
  const cDelete = assertOp(spec, "/{containerName}?restype=container", "delete");
  const sListC = assertOp(spec, "/?comp=list", "get");
  const bUpload = assertOp(spec, "/{containerName}/{blob}?BlockBlob", "put");
  const bDownload = assertOp(spec, "/{containerName}/{blob}", "get");
  const bDelete = assertOp(spec, "/{containerName}/{blob}", "delete");
  const cListB = assertOp(spec, "/{containerName}?restype=container&comp=list&flat", "get");

  const ir = {
    irVersion: "0.2.0",
    protocol: "storage-blob",
    source: {
      repo: "Azure/azure-rest-api-specs",
      commit: SPEC_COMMIT,
      specPath: relPath,
      apiVersion,
    },
    service: {
      name: "storage.blob",
      packageName: "azure.storage.blob",
      namespace: "azure.storage.blob",
      title: "Azure Storage Blob Service",
      apiVersion,
      defaultScope: "https://storage.azure.com/.default",
    },
    schemas: {
      StorageVoidResponse: {
        kind: "struct",
        json: false,
        description: "Response metadata for empty-body Azure Storage operations.",
        fields: [
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      ContainerCreateResponse: {
        kind: "struct",
        json: false,
        description: "Response metadata for Container_Create.",
        fields: [
          { name: "etag", type: "string", required: false, description: "Entity tag of the created container." },
          { name: "last_modified", type: "string", required: false, description: "Last-Modified timestamp." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      ContainerItem: {
        kind: "struct",
        json: false,
        description: "A container entry returned by Service_ListContainersSegment.",
        fields: [
          { name: "name", type: "string", required: true, description: "Container name." },
          { name: "etag", type: "string", required: false, description: "Container ETag." },
          { name: "last_modified", type: "string", required: false, description: "Container Last-Modified timestamp." },
        ],
      },
      ListContainersResponse: {
        kind: "struct",
        json: false,
        description: "Page of containers returned by Service_ListContainersSegment.",
        fields: [
          { name: "containers", type: "array<ContainerItem>", required: true, description: "Containers in this page." },
          { name: "next_marker", type: "string", required: false, description: "Continuation marker when more pages exist." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      BlobUploadResponse: {
        kind: "struct",
        json: false,
        description: "Response metadata for BlockBlob_Upload.",
        fields: [
          { name: "etag", type: "string", required: false, description: "Entity tag of the uploaded blob." },
          { name: "last_modified", type: "string", required: false, description: "Last-Modified timestamp." },
          { name: "content_md5", type: "string", required: false, description: "Base64 MD5 checksum returned by Storage." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      BlobDownloadResponse: {
        kind: "struct",
        json: false,
        description: "Downloaded blob payload and response metadata.",
        fields: [
          { name: "body", type: "bytes", required: true, description: "Raw binary blob payload." },
          { name: "content_type", type: "string", required: false, description: "Content-Type header." },
          { name: "etag", type: "string", required: false, description: "Entity tag of the blob." },
          { name: "last_modified", type: "string", required: false, description: "Last-Modified timestamp." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      BlobItem: {
        kind: "struct",
        json: false,
        description: "A blob entry returned by Container_ListBlobFlatSegment (Deleted and Snapshot are optional per Azure wire behavior).",
        fields: [
          { name: "name", type: "string", required: true, description: "Blob name." },
          { name: "content_length", type: "u64", required: false, description: "Blob content length in bytes." },
          { name: "content_type", type: "string", required: false, description: "Blob Content-Type." },
          { name: "etag", type: "string", required: false, description: "Blob ETag." },
          { name: "last_modified", type: "string", required: false, description: "Blob Last-Modified timestamp." },
          { name: "blob_type", type: "string", required: false, description: "Blob type (e.g. BlockBlob)." },
          { name: "deleted", type: "bool", required: false, description: "Present only when include=deleted is requested." },
          { name: "snapshot", type: "string", required: false, description: "Present only for blob snapshots." },
        ],
      },
      ListBlobsResponse: {
        kind: "struct",
        json: false,
        description: "Page of blobs returned by Container_ListBlobFlatSegment.",
        fields: [
          { name: "blobs", type: "array<BlobItem>", required: true, description: "Blobs in this page." },
          { name: "next_marker", type: "string", required: false, description: "Continuation marker when more pages exist." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
    },
    operations: [
      {
        operationId: cCreate.operationId,
        fnName: "create_container",
        requestType: "CreateContainerRequest",
        description: cleanDoc(cCreate.description),
        httpMethod: "PUT",
        pathTemplate: "/{containerName}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "restype", in: "query", required: true, type: "string", constantValue: "container" },
        ],
        responseKind: "storageContainerCreate",
        responseType: "ContainerCreateResponse",
      },
      {
        operationId: cDelete.operationId,
        fnName: "delete_container",
        requestType: "DeleteContainerRequest",
        description: cleanDoc(cDelete.description),
        httpMethod: "DELETE",
        pathTemplate: "/{containerName}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "restype", in: "query", required: true, type: "string", constantValue: "container" },
        ],
        responseKind: "storageVoid",
        responseType: "StorageVoidResponse",
      },
      {
        operationId: sListC.operationId,
        fnName: "list_containers",
        requestType: "ListContainersRequest",
        description: cleanDoc(sListC.description),
        httpMethod: "GET",
        pathTemplate: "/",
        parameters: [
          { name: "comp", in: "query", required: true, type: "string", constantValue: "list" },
          { name: "prefix", field: "prefix", in: "query", required: false, type: "string" },
          { name: "marker", field: "marker", in: "query", required: false, type: "string" },
          { name: "maxresults", field: "max_results", in: "query", required: false, type: "u32" },
        ],
        responseKind: "storageListContainers",
        responseType: "ListContainersResponse",
        pagination: { kind: "storageMarker", itemType: "ContainerItem", itemsField: "containers" },
      },
      {
        operationId: bUpload.operationId,
        fnName: "upload_blob",
        requestType: "UploadBlobRequest",
        description: cleanDoc(bUpload.description),
        httpMethod: "PUT",
        pathTemplate: "/{containerName}/{blob}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "blob", field: "blob", in: "pathSegments", required: true, type: "string" },
          { name: "Content-Type", field: "content_type", in: "contentType", required: false, type: "string", defaultValue: "application/octet-stream" },
        ],
        fixedHeaders: [{ name: "x-ms-blob-type", value: "BlockBlob" }],
        bodyParam: { field: "body", type: "bytes", encoding: "binary" },
        responseKind: "storageBlobUpload",
        responseType: "BlobUploadResponse",
      },
      {
        operationId: bDownload.operationId,
        fnName: "download_blob",
        requestType: "DownloadBlobRequest",
        description: cleanDoc(bDownload.description),
        httpMethod: "GET",
        pathTemplate: "/{containerName}/{blob}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "blob", field: "blob", in: "pathSegments", required: true, type: "string" },
        ],
        responseKind: "storageBlobDownload",
        responseType: "BlobDownloadResponse",
      },
      {
        operationId: bDelete.operationId,
        fnName: "delete_blob",
        requestType: "DeleteBlobRequest",
        description: cleanDoc(bDelete.description),
        httpMethod: "DELETE",
        pathTemplate: "/{containerName}/{blob}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "blob", field: "blob", in: "pathSegments", required: true, type: "string" },
        ],
        responseKind: "storageVoid",
        responseType: "StorageVoidResponse",
      },
      {
        operationId: cListB.operationId,
        fnName: "list_blobs",
        requestType: "ListBlobsRequest",
        description: cleanDoc(cListB.description),
        httpMethod: "GET",
        pathTemplate: "/{containerName}",
        parameters: [
          { name: "containerName", field: "container", in: "path", required: true, type: "string" },
          { name: "restype", in: "query", required: true, type: "string", constantValue: "container" },
          { name: "comp", in: "query", required: true, type: "string", constantValue: "list" },
          { name: "prefix", field: "prefix", in: "query", required: false, type: "string" },
          { name: "marker", field: "marker", in: "query", required: false, type: "string" },
          { name: "maxresults", field: "max_results", in: "query", required: false, type: "u32" },
        ],
        responseKind: "storageListBlobs",
        responseType: "ListBlobsResponse",
        pagination: { kind: "storageMarker", itemType: "BlobItem", itemsField: "blobs" },
      },
    ],
  };

  writeIr("specs/ir/azure-storage-blob.ir.json", ir);
}

// ---------------------------------------------------------------------------
// 3. azure.storage.queue (Storage Queue Data Plane, API version 2018-03-28)
// ---------------------------------------------------------------------------
{
  const { relPath, spec } = loadSpec(
    "specification/storage/data-plane/QueueStorage/stable/2018-03-28/queue.json",
  );
  const apiVersion = spec.info.version;
  const qCreate = assertOp(spec, "/{queueName}", "put");
  const qDelete = assertOp(spec, "/{queueName}", "delete");
  const sListQ = assertOp(spec, "/?comp=list", "get");
  const mEnqueue = assertOp(spec, "/{queueName}/messages", "post");
  const mDequeue = assertOp(spec, "/{queueName}/messages", "get");
  const mPeek = assertOp(spec, "/{queueName}/messages?peekonly=true", "get");
  const mDelete = assertOp(spec, "/{queueName}/messages/{messageid}", "delete");

  const ir = {
    irVersion: "0.2.0",
    protocol: "storage-queue",
    source: {
      repo: "Azure/azure-rest-api-specs",
      commit: SPEC_COMMIT,
      specPath: relPath,
      apiVersion,
    },
    service: {
      name: "storage.queue",
      packageName: "azure.storage.queue",
      namespace: "azure.storage.queue",
      title: "Azure Storage Queue Service",
      apiVersion,
      defaultScope: "https://storage.azure.com/.default",
    },
    schemas: {
      StorageVoidResponse: {
        kind: "struct",
        json: false,
        description: "Response metadata for empty-body Azure Queue Storage operations.",
        fields: [
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      QueueItem: {
        kind: "struct",
        json: false,
        description: "A queue entry returned by Service_ListQueuesSegment.",
        fields: [
          { name: "name", type: "string", required: true, description: "Queue name." },
        ],
      },
      ListQueuesResponse: {
        kind: "struct",
        json: false,
        description: "Page of queues returned by Service_ListQueuesSegment.",
        fields: [
          { name: "queues", type: "array<QueueItem>", required: true, description: "Queues in this page." },
          { name: "next_marker", type: "string", required: false, description: "Continuation marker when more pages exist." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      EnqueuedMessage: {
        kind: "struct",
        json: false,
        description: "Receipt returned when enqueuing a queue message.",
        fields: [
          { name: "message_id", type: "string", required: true, description: "The ID of the enqueued message." },
          { name: "pop_receipt", type: "string", required: true, description: "Opaque pop receipt required to delete or update the message." },
          { name: "insertion_time", type: "string", required: false, description: "UTC insertion timestamp." },
          { name: "expiration_time", type: "string", required: false, description: "UTC expiration timestamp." },
          { name: "time_next_visible", type: "string", required: false, description: "UTC time when message becomes visible again." },
          { name: "request_id", type: "string", required: false, description: "x-ms-request-id response header." },
        ],
      },
      DequeuedMessage: {
        kind: "struct",
        json: false,
        description: "A message dequeued from an Azure Storage Queue.",
        fields: [
          { name: "message_id", type: "string", required: true, description: "Message identifier." },
          { name: "pop_receipt", type: "string", required: true, description: "Opaque pop receipt required to delete this message." },
          { name: "message_text", type: "string", required: true, description: "Decoded message text." },
          { name: "dequeue_count", type: "u64", required: false, description: "Number of times this message has been dequeued." },
          { name: "insertion_time", type: "string", required: false, description: "UTC insertion timestamp." },
          { name: "expiration_time", type: "string", required: false, description: "UTC expiration timestamp." },
          { name: "time_next_visible", type: "string", required: false, description: "UTC time when message becomes visible again." },
        ],
      },
      PeekedMessage: {
        kind: "struct",
        json: false,
        description: "A message peeked from an Azure Storage Queue without changing visibility.",
        fields: [
          { name: "message_id", type: "string", required: true, description: "Message identifier." },
          { name: "message_text", type: "string", required: true, description: "Decoded message text." },
          { name: "dequeue_count", type: "u64", required: false, description: "Number of times this message has been dequeued." },
          { name: "insertion_time", type: "string", required: false, description: "UTC insertion timestamp." },
          { name: "expiration_time", type: "string", required: false, description: "UTC expiration timestamp." },
        ],
      },
    },
    operations: [
      {
        operationId: qCreate.operationId,
        fnName: "create_queue",
        requestType: "CreateQueueRequest",
        description: cleanDoc(qCreate.description),
        httpMethod: "PUT",
        pathTemplate: "/{queueName}",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
        ],
        responseKind: "storageVoid",
        responseType: "StorageVoidResponse",
      },
      {
        operationId: qDelete.operationId,
        fnName: "delete_queue",
        requestType: "DeleteQueueRequest",
        description: cleanDoc(qDelete.description),
        httpMethod: "DELETE",
        pathTemplate: "/{queueName}",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
        ],
        responseKind: "storageVoid",
        responseType: "StorageVoidResponse",
      },
      {
        operationId: sListQ.operationId,
        fnName: "list_queues",
        requestType: "ListQueuesRequest",
        description: cleanDoc(sListQ.description),
        httpMethod: "GET",
        pathTemplate: "/",
        parameters: [
          { name: "comp", in: "query", required: true, type: "string", constantValue: "list" },
          { name: "prefix", field: "prefix", in: "query", required: false, type: "string" },
          { name: "marker", field: "marker", in: "query", required: false, type: "string" },
          { name: "maxresults", field: "max_results", in: "query", required: false, type: "u32" },
        ],
        responseKind: "storageListQueues",
        responseType: "ListQueuesResponse",
        pagination: { kind: "storageMarker", itemType: "QueueItem", itemsField: "queues" },
      },
      {
        operationId: mEnqueue.operationId,
        fnName: "enqueue_message",
        requestType: "EnqueueMessageRequest",
        description: cleanDoc(mEnqueue.description),
        httpMethod: "POST",
        pathTemplate: "/{queueName}/messages",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
          { name: "visibilitytimeout", field: "visibility_timeout", in: "query", required: false, type: "i32" },
          { name: "messagettl", field: "message_ttl", in: "query", required: false, type: "i32" },
        ],
        bodyParam: { field: "message_text", type: "string", encoding: "queueMessageXml" },
        responseKind: "storageEnqueueMessage",
        responseType: "EnqueuedMessage",
      },
      {
        operationId: mDequeue.operationId,
        fnName: "dequeue_messages",
        requestType: "DequeueMessagesRequest",
        description: cleanDoc(mDequeue.description),
        httpMethod: "GET",
        pathTemplate: "/{queueName}/messages",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
          { name: "numofmessages", field: "num_of_messages", in: "query", required: false, type: "u32" },
          { name: "visibilitytimeout", field: "visibility_timeout", in: "query", required: false, type: "i32" },
        ],
        responseKind: "storageDequeueMessages",
        responseType: "Vec<DequeuedMessage>",
      },
      {
        operationId: mPeek.operationId,
        fnName: "peek_messages",
        requestType: "PeekMessagesRequest",
        description: cleanDoc(mPeek.description),
        httpMethod: "GET",
        pathTemplate: "/{queueName}/messages",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
          { name: "peekonly", in: "query", required: true, type: "string", constantValue: "true" },
          { name: "numofmessages", field: "num_of_messages", in: "query", required: false, type: "u32" },
        ],
        responseKind: "storagePeekMessages",
        responseType: "Vec<PeekedMessage>",
      },
      {
        operationId: mDelete.operationId,
        fnName: "delete_message",
        requestType: "DeleteMessageRequest",
        description: cleanDoc(mDelete.description),
        httpMethod: "DELETE",
        pathTemplate: "/{queueName}/messages/{messageid}",
        parameters: [
          { name: "queueName", field: "queue", in: "path", required: true, type: "string" },
          { name: "messageid", field: "message_id", in: "path", required: true, type: "string" },
          { name: "popreceipt", field: "pop_receipt", in: "query", required: true, type: "string" },
        ],
        responseKind: "storageVoid",
        responseType: "StorageVoidResponse",
      },
    ],
  };

  writeIr("specs/ir/azure-storage-queue.ir.json", ir);
}

// ---------------------------------------------------------------------------
// 4. azure.keyvault.secrets (Key Vault Data Plane, API version 7.5)
// ---------------------------------------------------------------------------
{
  const { relPath, spec } = loadSpec(
    "specification/keyvault/data-plane/Secrets/stable/7.5/secrets.json",
  );
  const apiVersion = spec.info.version;
  const sSet = assertOp(spec, "/secrets/{secret-name}", "put");
  const sGet = assertOp(spec, "/secrets/{secret-name}/{secret-version}", "get");
  const sList = assertOp(spec, "/secrets", "get");
  const sDel = assertOp(spec, "/secrets/{secret-name}", "delete");

  const ir = {
    irVersion: "0.2.0",
    protocol: "keyvault-json",
    source: {
      repo: "Azure/azure-rest-api-specs",
      commit: SPEC_COMMIT,
      specPath: relPath,
      apiVersion,
    },
    service: {
      name: "keyvault.secrets",
      packageName: "azure.keyvault.secrets",
      namespace: "azure.keyvault.secrets",
      title: "Azure Key Vault Secrets",
      apiVersion,
      defaultScope: "https://vault.azure.net/.default",
    },
    schemas: {
      SecretAttributes: {
        kind: "struct",
        json: true,
        description: "The secret management attributes.",
        fields: [
          { name: "enabled", wireName: "enabled", type: "bool", required: false, description: "Determines whether the secret is enabled." },
          { name: "not_before", wireName: "nbf", type: "i64", required: false, description: "Not before date in UTC epoch seconds." },
          { name: "expires", wireName: "exp", type: "i64", required: false, description: "Expiry date in UTC epoch seconds." },
          { name: "created", wireName: "created", type: "i64", required: false, description: "Creation time in UTC epoch seconds." },
          { name: "updated", wireName: "updated", type: "i64", required: false, description: "Last updated time in UTC epoch seconds." },
          { name: "recovery_level", wireName: "recoveryLevel", type: "string", required: false, description: "Deletion recovery level." },
        ],
      },
      SetSecretParameters: {
        kind: "struct",
        json: true,
        description: "The secret set parameters payload.",
        fields: [
          { name: "value", wireName: "value", type: "string", required: true, description: "The value of the secret (sensitive; never log)." },
          { name: "content_type", wireName: "contentType", type: "string", required: false, description: "Type of the secret value such as a password." },
          { name: "attributes", wireName: "attributes", type: "SecretAttributes", required: false, description: "The secret management attributes." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "Application specific metadata." },
        ],
      },
      SecretBundle: {
        kind: "struct",
        json: true,
        description: "A secret consisting of a value, id and its attributes.",
        fields: [
          { name: "value", wireName: "value", type: "string", required: false, description: "The secret value (sensitive; never log)." },
          { name: "id", wireName: "id", type: "string", required: false, description: "The secret id." },
          { name: "content_type", wireName: "contentType", type: "string", required: false, description: "The content type of the secret." },
          { name: "attributes", wireName: "attributes", type: "SecretAttributes", required: false, description: "The secret management attributes." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "Application specific metadata." },
          { name: "kid", wireName: "kid", type: "string", required: false, description: "Key id if the secret backs a certificate." },
          { name: "managed", wireName: "managed", type: "bool", required: false, description: "True if the secret's lifetime is managed by Key Vault." },
        ],
      },
      DeletedSecretBundle: {
        kind: "struct",
        json: true,
        description: "A Deleted Secret consisting of its previous id, attributes and recovery information.",
        fields: [
          { name: "recovery_id", wireName: "recoveryId", type: "string", required: false, description: "The URL of the recovery object." },
          { name: "scheduled_purge_date", wireName: "scheduledPurgeDate", type: "i64", required: false, description: "Scheduled purge date in UTC epoch seconds." },
          { name: "deleted_date", wireName: "deletedDate", type: "i64", required: false, description: "Deleted date in UTC epoch seconds." },
          { name: "id", wireName: "id", type: "string", required: false, description: "The secret id." },
          { name: "content_type", wireName: "contentType", type: "string", required: false, description: "The content type of the secret." },
          { name: "attributes", wireName: "attributes", type: "SecretAttributes", required: false, description: "The secret management attributes." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "Application specific metadata." },
        ],
      },
      SecretItem: {
        kind: "struct",
        json: true,
        description: "The secret item containing secret metadata.",
        fields: [
          { name: "id", wireName: "id", type: "string", required: false, description: "Secret identifier." },
          { name: "attributes", wireName: "attributes", type: "SecretAttributes", required: false, description: "The secret management attributes." },
          { name: "tags", wireName: "tags", type: "map<string,string>", required: false, description: "Application specific metadata." },
          { name: "content_type", wireName: "contentType", type: "string", required: false, description: "Type of the secret value." },
          { name: "managed", wireName: "managed", type: "bool", required: false, description: "True if managed by Key Vault." },
        ],
      },
      SecretListResult: {
        kind: "struct",
        json: true,
        description: "The secret list result.",
        fields: [
          { name: "value", wireName: "value", type: "array<SecretItem>", required: true, description: "A response message containing a list of secrets in the key vault." },
          { name: "next_link", wireName: "nextLink", type: "string", required: false, description: "The URL to get the next set of secrets." },
        ],
      },
    },
    operations: [
      {
        operationId: sSet.operationId,
        fnName: "set_secret",
        requestType: "SetSecretRequest",
        description: cleanDoc(sSet.description),
        httpMethod: "PUT",
        pathTemplate: "/secrets/{secret-name}",
        parameters: [
          { name: "secret-name", field: "secret_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        bodyParam: { field: "body", type: "SetSecretParameters", encoding: "json" },
        responseKind: "json",
        responseType: "SecretBundle",
      },
      {
        operationId: sGet.operationId,
        fnName: "get_secret",
        requestType: "GetSecretRequest",
        description: cleanDoc(sGet.description),
        httpMethod: "GET",
        pathTemplate: "/secrets/{secret-name}/{secret-version}",
        parameters: [
          { name: "secret-name", field: "secret_name", in: "path", required: true, type: "string" },
          { name: "secret-version", field: "secret_version", in: "optionalPath", required: false, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        responseKind: "json",
        responseType: "SecretBundle",
      },
      {
        operationId: sList.operationId,
        fnName: "get_secrets",
        requestType: "GetSecretsRequest",
        description: cleanDoc(sList.description),
        httpMethod: "GET",
        pathTemplate: "/secrets",
        parameters: [
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
          { name: "maxresults", field: "max_results", in: "query", required: false, type: "i32" },
        ],
        responseKind: "json",
        responseType: "SecretListResult",
        pagination: { kind: "armNextLink", itemType: "SecretItem" },
      },
      {
        operationId: sDel.operationId,
        fnName: "delete_secret",
        requestType: "DeleteSecretRequest",
        description: cleanDoc(sDel.description),
        httpMethod: "DELETE",
        pathTemplate: "/secrets/{secret-name}",
        parameters: [
          { name: "secret-name", field: "secret_name", in: "path", required: true, type: "string" },
          { name: "api-version", in: "query", required: true, type: "string", constantValue: apiVersion },
        ],
        responseKind: "json",
        responseType: "DeletedSecretBundle",
      },
    ],
  };

  writeIr("specs/ir/azure-keyvault-secrets.ir.json", ir);
}
