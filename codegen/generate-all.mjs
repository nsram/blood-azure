#!/usr/bin/env node
// Deterministic Blood 0.0.24 code generator for all P0 blood-azure service packages.
// Reads specs/ir/*.ir.json and writes azure/<service>/{package,types,operations}.blood.
//
// Usage: node codegen/generate-all.mjs

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const TARGETS = [
  { ir: "specs/ir/azure-resources.ir.json", outDir: "azure/resources" },
  { ir: "specs/ir/azure-storage-blob.ir.json", outDir: "azure/storage/blob" },
  { ir: "specs/ir/azure-storage-queue.ir.json", outDir: "azure/storage/queue" },
  { ir: "specs/ir/azure-keyvault-secrets.ir.json", outDir: "azure/keyvault/secrets" },
];

const STD_NEEDS =
  "needs { azure.core.Transport, azure.core.TokenCredential, azure.core.Endpoint, azure.core.Clock, azure.core.Random, azure.core.RetryConfig }";

function mapType(irType) {
  if (irType === "string") return "str";
  if (irType === "i32") return "i32";
  if (irType === "i64") return "i64";
  if (irType === "u32") return "u32";
  if (irType === "u64") return "u64";
  if (irType === "bool") return "bool";
  if (irType === "bytes") return "Vec<u8>";
  if (irType.startsWith("array<") && irType.endsWith(">")) {
    return "Vec<" + mapType(irType.slice(6, -1)) + ">";
  }
  if (irType === "map<string,string>") return "Map<str, str>";
  return irType;
}

function escapeBloodStr(s) {
  return String(s).split("\\").join("\\\\").split('"').join('\\"').split("$").join("$$");
}

function methodEnum(m) {
  switch (m.toUpperCase()) {
    case "GET": return "azure.core.HttpMethod.Get";
    case "HEAD": return "azure.core.HttpMethod.Head";
    case "POST": return "azure.core.HttpMethod.Post";
    case "PUT": return "azure.core.HttpMethod.Put";
    case "PATCH": return "azure.core.HttpMethod.Patch";
    case "DELETE": return "azure.core.HttpMethod.Delete";
    default: throw new Error("Unsupported HTTP method: " + m);
  }
}

function renderPathCode(op) {
  const out = [];
  const tpl = op.pathTemplate;
  if (tpl === "/") {
    out.push('    let path: str = "/"');
    return out;
  }
  out.push('    let path: str = ""');
  const paramByName = new Map(op.parameters.map((p) => [p.name, p]));
  const tokens = tpl.split(/(\{[^}]+\})/g).filter((t) => t.length > 0);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.startsWith("{") && tok.endsWith("}")) {
      const pName = tok.slice(1, -1);
      const p = paramByName.get(pName);
      if (!p) throw new Error("Unknown path param {" + pName + "} in " + op.operationId);
      if (p.in === "optionalPath") {
        out.push("    if req." + p.field + " is .Some(v) {");
        out.push('        path.push("/")');
        out.push("        path.push(azure.core.encode_path_segment(v))");
        out.push("    }");
      } else if (p.in === "pathSegments") {
        out.push("    path.push(azure.core.encode_path_segments(req." + p.field + "))");
      } else {
        out.push("    path.push(azure.core.encode_path_segment(req." + p.field + "))");
      }
    } else {
      const next = tokens[i + 1];
      if (tok === "/" && next && next.startsWith("{") && next.endsWith("}")) {
        const nextP = paramByName.get(next.slice(1, -1));
        if (nextP && nextP.in === "optionalPath") {
          continue;
        }
      }
      out.push('    path.push("' + escapeBloodStr(tok) + '")');
    }
  }
  return out;
}

function renderQueryCode(op) {
  const out = ["    let query: Vec<azure.core.QueryParam> = []"];
  for (const p of op.parameters) {
    if (p.in !== "query") continue;
    const wireName = escapeBloodStr(p.name);
    if (p.constantValue !== undefined) {
      out.push('    query.push(azure.core.QueryParam { name: "' + wireName + '", value: "' + escapeBloodStr(p.constantValue) + '" })');
    } else if (p.required) {
      const valExpr = p.type === "string" ? "req." + p.field + ".clone()" : '"${req.' + p.field + '}"';
      out.push('    query.push(azure.core.QueryParam { name: "' + wireName + '", value: ' + valExpr + " })");
    } else {
      out.push("    if req." + p.field + " is .Some(v) {");
      const valExpr = p.type === "string" ? "v.clone()" : '"${v}"';
      out.push('        query.push(azure.core.QueryParam { name: "' + wireName + '", value: ' + valExpr + " })");
      out.push("    }");
    }
  }
  return out;
}

function renderHeadersCode(ir, op) {
  const isStorage = ir.protocol === "storage-blob" || ir.protocol === "storage-queue";
  const hdrs = [];
  if (isStorage) {
    hdrs.push('azure.core.Header { name: "x-ms-version", value: "' + escapeBloodStr(ir.service.apiVersion) + '" }');
  }
  for (const h of op.fixedHeaders || []) {
    hdrs.push('azure.core.Header { name: "' + escapeBloodStr(h.name) + '", value: "' + escapeBloodStr(h.value) + '" }');
  }
  if (hdrs.length === 0) return [];
  return ["    let headers: Vec<azure.core.Header> = [" + hdrs.join(", ") + "]"];
}

function renderStorageHelpers(protocol) {
  if (protocol === "storage-blob") {
    return [
      "priv fn parse_u64_opt(s: Option<str>) -> Option<u64> {",
      "    let .Some(raw) = s else { return .None }",
      "    let parsed: Option<u64> = try std.num.parse_u64(raw.trim())",
      "    parsed",
      "}",
      "",
      "priv fn parse_bool_opt(s: Option<str>) -> Option<bool> {",
      "    let .Some(raw) = s else { return .None }",
      "    let t = raw.trim()",
      '    if t == "true" { .Some(true) } else if t == "false" { .Some(false) } else { .None }',
      "}",
      "",
      "priv fn decode_list_containers(res: azure.core.HttpResponse) -> ListContainersResponse fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "Container")',
      "    let containers: Vec<ContainerItem> = []",
      "    for block in blocks {",
      '        let name = azure.core.xml_tag_text(block, "Name") ?? ""',
      "        containers.push(ContainerItem {",
      "            name",
      '            etag: azure.core.xml_tag_nonempty(block, "Etag")',
      '            last_modified: azure.core.xml_tag_nonempty(block, "Last-Modified")',
      "        })",
      "    }",
      "    ListContainersResponse {",
      "        containers",
      '        next_marker: azure.core.xml_tag_nonempty(xml, "NextMarker")',
      '        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")',
      "    }",
      "}",
      "",
      "priv fn decode_list_blobs(res: azure.core.HttpResponse) -> ListBlobsResponse fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "Blob")',
      "    let blobs: Vec<BlobItem> = []",
      "    for block in blocks {",
      '        let name = azure.core.xml_tag_text(block, "Name") ?? ""',
      "        blobs.push(BlobItem {",
      "            name",
      '            content_length: parse_u64_opt(azure.core.xml_tag_nonempty(block, "Content-Length"))',
      '            content_type: azure.core.xml_tag_nonempty(block, "Content-Type")',
      '            etag: azure.core.xml_tag_nonempty(block, "Etag")',
      '            last_modified: azure.core.xml_tag_nonempty(block, "Last-Modified")',
      '            blob_type: azure.core.xml_tag_nonempty(block, "BlobType")',
      '            deleted: parse_bool_opt(azure.core.xml_tag_nonempty(block, "Deleted"))',
      '            snapshot: azure.core.xml_tag_nonempty(block, "Snapshot")',
      "        })",
      "    }",
      "    ListBlobsResponse {",
      "        blobs",
      '        next_marker: azure.core.xml_tag_nonempty(xml, "NextMarker")',
      '        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")',
      "    }",
      "}",
    ].join("\n");
  }
  if (protocol === "storage-queue") {
    return [
      "priv fn parse_u64_opt(s: Option<str>) -> Option<u64> {",
      "    let .Some(raw) = s else { return .None }",
      "    let parsed: Option<u64> = try std.num.parse_u64(raw.trim())",
      "    parsed",
      "}",
      "",
      "priv fn decode_list_queues(res: azure.core.HttpResponse) -> ListQueuesResponse fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "Queue")',
      "    let queues: Vec<QueueItem> = []",
      "    for block in blocks {",
      '        let name = azure.core.xml_tag_text(block, "Name") ?? ""',
      "        queues.push(QueueItem { name })",
      "    }",
      "    ListQueuesResponse {",
      "        queues",
      '        next_marker: azure.core.xml_tag_nonempty(xml, "NextMarker")',
      '        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")',
      "    }",
      "}",
      "",
      "priv fn decode_enqueued_message(res: azure.core.HttpResponse) -> EnqueuedMessage fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "QueueMessage")',
      "    let block = if blocks.len() > 0 { blocks[0].clone() } else { xml }",
      "    EnqueuedMessage {",
      '        message_id: azure.core.xml_tag_text(block, "MessageId") ?? ""',
      '        pop_receipt: azure.core.xml_tag_text(block, "PopReceipt") ?? ""',
      '        insertion_time: azure.core.xml_tag_nonempty(block, "InsertionTime")',
      '        expiration_time: azure.core.xml_tag_nonempty(block, "ExpirationTime")',
      '        time_next_visible: azure.core.xml_tag_nonempty(block, "TimeNextVisible")',
      '        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")',
      "    }",
      "}",
      "",
      "priv fn decode_dequeued_messages(res: azure.core.HttpResponse) -> Vec<DequeuedMessage> fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "QueueMessage")',
      "    let out: Vec<DequeuedMessage> = []",
      "    for block in blocks {",
      "        out.push(DequeuedMessage {",
      '            message_id: azure.core.xml_tag_text(block, "MessageId") ?? ""',
      '            pop_receipt: azure.core.xml_tag_text(block, "PopReceipt") ?? ""',
      '            message_text: azure.core.xml_tag_text(block, "MessageText") ?? ""',
      '            dequeue_count: parse_u64_opt(azure.core.xml_tag_nonempty(block, "DequeueCount"))',
      '            insertion_time: azure.core.xml_tag_nonempty(block, "InsertionTime")',
      '            expiration_time: azure.core.xml_tag_nonempty(block, "ExpirationTime")',
      '            time_next_visible: azure.core.xml_tag_nonempty(block, "TimeNextVisible")',
      "        })",
      "    }",
      "    out",
      "}",
      "",
      "priv fn decode_peeked_messages(res: azure.core.HttpResponse) -> Vec<PeekedMessage> fails { azure.core.AzureError } {",
      "    let xml = azure.core.xml_validate_root(res.body.view_of(), res.status, res.headers.view_of())?",
      '    let blocks = azure.core.xml_all_blocks(xml, "QueueMessage")',
      "    let out: Vec<PeekedMessage> = []",
      "    for block in blocks {",
      "        out.push(PeekedMessage {",
      '            message_id: azure.core.xml_tag_text(block, "MessageId") ?? ""',
      '            message_text: azure.core.xml_tag_text(block, "MessageText") ?? ""',
      '            dequeue_count: parse_u64_opt(azure.core.xml_tag_nonempty(block, "DequeueCount"))',
      '            insertion_time: azure.core.xml_tag_nonempty(block, "InsertionTime")',
      '            expiration_time: azure.core.xml_tag_nonempty(block, "ExpirationTime")',
      "        })",
      "    }",
      "    out",
      "}",
    ].join("\n");
  }
  return null;
}

function generateService(irPath, outDir) {
  const ir = JSON.parse(readFileSync(resolve(irPath), "utf8"));
  const header = [
    "// AUTO-GENERATED by codegen/generate-all.mjs from " + irPath + " (irVersion " + ir.irVersion + ").",
    "// Source spec: " + ir.source.repo + "@" + ir.source.commit.slice(0, 12) + " (" + ir.source.specPath + ", apiVersion " + ir.source.apiVersion + ").",
    "// Do not edit by hand.",
    "",
  ].join("\n");

  const packageBlood = header + [
    "/// " + ir.service.title + " (API version " + ir.service.apiVersion + ").",
    "Package {",
    '    name: "' + ir.service.packageName + '"',
    '    version: "0.1.0"',
    "    caps: []",
    "    deps: [",
    '        Dep { name: "azure.core", caps: [] }',
    "    ]",
    "}",
    "",
  ].join("\n");

  const typeBlocks = [];
  for (const [name, schema] of Object.entries(ir.schemas)) {
    const out = [];
    if (schema.description) out.push("/// " + schema.description);
    out.push(schema.json ? "@derive(Eq, std.Json)" : "@derive(Eq)");
    out.push("pub struct " + name + " {");
    for (const f of schema.fields) {
      const bType = mapType(f.type);
      if (schema.json) {
        const attrs = [];
        if (f.wireName && f.wireName !== f.name) attrs.push('rename: "' + f.wireName + '"');
        if (!f.required) attrs.push("omit_empty: true");
        if (attrs.length > 0) out.push("    @std.Json(" + attrs.join(", ") + ")");
      }
      if (f.required) {
        if (bType.startsWith("Vec<")) {
          out.push("    pub " + f.name + ": " + bType + " = []");
        } else {
          out.push("    pub " + f.name + ": " + bType);
        }
      } else {
        out.push("    pub " + f.name + ": Option<" + bType + "> = .None");
      }
    }
    out.push("}");
    typeBlocks.push(out.join("\n"));
  }

  for (const op of ir.operations) {
    const out = [];
    out.push("/// Request parameters for " + op.operationId + ".");
    out.push("@derive(Eq)");
    out.push("pub struct " + op.requestType + " {");
    for (const p of op.parameters) {
      if (p.constantValue !== undefined) continue;
      const bType = mapType(p.type);
      if (p.required) {
        out.push("    pub " + p.field + ": " + bType);
      } else {
        out.push("    pub " + p.field + ": Option<" + bType + "> = .None");
      }
    }
    if (op.bodyParam) {
      out.push("    pub " + op.bodyParam.field + ": " + mapType(op.bodyParam.type));
    }
    out.push("}");
    typeBlocks.push(out.join("\n"));
  }

  const typesBlood = header + "namespace " + ir.service.namespace + "\n\n" + typeBlocks.join("\n\n") + "\n";

  const opBlocks = [];
  if (ir.service.defaultEndpoint) {
    opBlocks.push("/// Default endpoint for " + ir.service.title + ".\npub fn default_endpoint() -> str { \"" + ir.service.defaultEndpoint + "\" }");
  }
  opBlocks.push("/// Default OAuth2 token scope for " + ir.service.title + ".\npub fn default_scope() -> str { \"" + ir.service.defaultScope + "\" }");
  opBlocks.push("/// Pinned API version for this generated client.\npub fn api_version() -> str { \"" + ir.service.apiVersion + "\" }");

  const storageHelpers = renderStorageHelpers(ir.protocol);
  if (storageHelpers) opBlocks.push(storageHelpers);

  for (const op of ir.operations) {
    const pathLines = renderPathCode(op);
    const queryLines = renderQueryCode(op);
    const headerLines = renderHeadersCode(ir, op);
    const m = methodEnum(op.httpMethod);
    const bodyLines = [
      ...pathLines,
      ...queryLines,
      ...headerLines,
      "    let url = azure.core.build_url(azure.core.Endpoint.base_url(), path, query)",
    ];

    if (op.responseKind === "json") {
      if (op.bodyParam && op.bodyParam.encoding === "json") {
        bodyLines.push("    let payload = std.bytes.of_str(std.json.encode(req." + op.bodyParam.field + "))");
        bodyLines.push("    azure.core.send_json<" + op.responseType + ">(" + m + ", url, default_scope(), .Some(payload))?");
      } else {
        bodyLines.push("    azure.core.send_json<" + op.responseType + ">(" + m + ", url, default_scope(), .None)?");
      }
    } else if (op.responseKind === "headExists") {
      bodyLines.push("    azure.core.send_head_exists(url, default_scope(), [])?");
    } else if (op.responseKind === "lro") {
      opBlocks.push([
        "/// " + op.description + " (polls LRO with explicit LroPollConfig).",
        "pub fn " + op.fnName + "_with_config(req: " + op.requestType + ", config: azure.core.LroPollConfig) -> " + op.responseType,
        "    " + STD_NEEDS,
        "    fails { azure.core.AzureError } {",
        ...bodyLines,
        "    let initial = azure.core.send_request(" + m + ", url, default_scope(), .None, false)?",
        "    azure.core.poll_lro(url, initial, default_scope(), config)?",
        "}",
        "",
        "/// " + op.description,
        "pub fn " + op.fnName + "(req: " + op.requestType + ") -> " + op.responseType,
        "    " + STD_NEEDS,
        "    fails { azure.core.AzureError } {",
        "    " + op.fnName + "_with_config(req, azure.core.LroPollConfig {})?",
        "}",
      ].join("\n"));
      continue;
    } else if (op.responseKind === "storageVoid") {
      bodyLines.push("    let res = azure.core.send_empty(" + m + ", url, default_scope(), headers.view_of())?");
      bodyLines.push('    StorageVoidResponse { request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id") }');
    } else if (op.responseKind === "storageContainerCreate") {
      bodyLines.push("    let res = azure.core.send_empty(" + m + ", url, default_scope(), headers.view_of())?");
      bodyLines.push("    ContainerCreateResponse {");
      bodyLines.push('        etag: azure.core.find_header(res.headers.view_of(), "etag")');
      bodyLines.push('        last_modified: azure.core.find_header(res.headers.view_of(), "last-modified")');
      bodyLines.push('        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")');
      bodyLines.push("    }");
    } else if (op.responseKind === "storageListContainers") {
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .None)?");
      bodyLines.push("    decode_list_containers(res)?");
    } else if (op.responseKind === "storageBlobUpload") {
      bodyLines.push('    let ct = req.content_type ?? "application/octet-stream"');
      bodyLines.push("    let res = azure.core.send_bytes(" + m + ", url, default_scope(), headers.view_of(), req.body, ct)?");
      bodyLines.push("    BlobUploadResponse {");
      bodyLines.push('        etag: azure.core.find_header(res.headers.view_of(), "etag")');
      bodyLines.push('        last_modified: azure.core.find_header(res.headers.view_of(), "last-modified")');
      bodyLines.push('        content_md5: azure.core.find_header(res.headers.view_of(), "content-md5")');
      bodyLines.push('        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")');
      bodyLines.push("    }");
    } else if (op.responseKind === "storageBlobDownload") {
      bodyLines.push("    let res = azure.core.send_empty(" + m + ", url, default_scope(), headers.view_of())?");
      bodyLines.push("    BlobDownloadResponse {");
      bodyLines.push("        body: res.body");
      bodyLines.push('        content_type: azure.core.find_header(res.headers.view_of(), "content-type")');
      bodyLines.push('        etag: azure.core.find_header(res.headers.view_of(), "etag")');
      bodyLines.push('        last_modified: azure.core.find_header(res.headers.view_of(), "last-modified")');
      bodyLines.push('        request_id: azure.core.find_header(res.headers.view_of(), "x-ms-request-id")');
      bodyLines.push("    }");
    } else if (op.responseKind === "storageListBlobs") {
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .None)?");
      bodyLines.push("    decode_list_blobs(res)?");
    } else if (op.responseKind === "storageListQueues") {
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .None)?");
      bodyLines.push("    decode_list_queues(res)?");
    } else if (op.responseKind === "storageEnqueueMessage") {
      bodyLines.push("    let escaped = azure.core.xml_escape(req.message_text)");
      bodyLines.push('    let xml_body = "<QueueMessage><MessageText>${escaped}</MessageText></QueueMessage>"');
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .Some(xml_body))?");
      bodyLines.push("    decode_enqueued_message(res)?");
    } else if (op.responseKind === "storageDequeueMessages") {
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .None)?");
      bodyLines.push("    decode_dequeued_messages(res)?");
    } else if (op.responseKind === "storagePeekMessages") {
      bodyLines.push("    let res = azure.core.send_xml(" + m + ", url, default_scope(), headers.view_of(), .None)?");
      bodyLines.push("    decode_peeked_messages(res)?");
    } else {
      throw new Error("Unknown responseKind: " + op.responseKind);
    }

    opBlocks.push([
      "/// " + op.description,
      "pub fn " + op.fnName + "(req: " + op.requestType + ") -> " + op.responseType,
      "    " + STD_NEEDS,
      "    fails { azure.core.AzureError } {",
      ...bodyLines,
      "}",
    ].join("\n"));

    if (op.pagination && op.pagination.kind === "armNextLink") {
      opBlocks.push([
        "/// Follows a validated nextLink continuation URL for " + op.operationId + ".",
        "pub fn " + op.fnName + "_next(next_link: str) -> " + op.responseType,
        "    " + STD_NEEDS,
        "    fails { azure.core.AzureError } {",
        "    azure.core.send_next_page<" + op.responseType + ">(azure.core.Endpoint.base_url(), next_link, default_scope())?",
        "}",
        "",
        "/// Lists all pages for " + op.operationId + " up to max_pages, validating each nextLink origin.",
        "pub fn " + op.fnName + "_all(req: " + op.requestType + ", max_pages: u32) -> Vec<" + op.pagination.itemType + ">",
        "    " + STD_NEEDS,
        "    fails { azure.core.AzureError } {",
        "    let items: Vec<" + op.pagination.itemType + "> = []",
        "    let page = " + op.fnName + "(req)?",
        "    for item in page.value {",
        "        items.push(item.clone())",
        "    }",
        "    let pages_read: u32 = 1",
        "    let next = page.next_link",
        "    while pages_read < max_pages {",
        "        let .Some(link) = next else { break }",
        "        let p = " + op.fnName + "_next(link)?",
        "        for item in p.value {",
        "            items.push(item.clone())",
        "        }",
        "        next = p.next_link",
        "        pages_read += 1",
        "    }",
        "    items",
        "}",
      ].join("\n"));
    } else if (op.pagination && op.pagination.kind === "storageMarker") {
      const itemsField = op.pagination.itemsField;
      opBlocks.push([
        "/// Lists all pages for " + op.operationId + " up to max_pages using NextMarker pagination.",
        "pub fn " + op.fnName + "_all(req: " + op.requestType + ", max_pages: u32) -> Vec<" + op.pagination.itemType + ">",
        "    " + STD_NEEDS,
        "    fails { azure.core.AzureError } {",
        "    let items: Vec<" + op.pagination.itemType + "> = []",
        "    let cur = req.clone()",
        "    let pages_read: u32 = 0",
        "    while pages_read < max_pages {",
        "        let page = " + op.fnName + "(cur)?",
        "        for item in page." + itemsField + " {",
        "            items.push(item.clone())",
        "        }",
        "        pages_read += 1",
        "        let .Some(m) = page.next_marker else { break }",
        "        cur.marker = .Some(m)",
        "    }",
        "    items",
        "}",
      ].join("\n"));
    }
  }

  const operationsBlood = header + "namespace " + ir.service.namespace + "\n\n" + opBlocks.join("\n\n") + "\n";

  const absOut = resolve(outDir);
  mkdirSync(absOut, { recursive: true });
  writeFileSync(resolve(absOut, "package.blood"), packageBlood, "utf8");
  writeFileSync(resolve(absOut, "types.blood"), typesBlood, "utf8");
  writeFileSync(resolve(absOut, "operations.blood"), operationsBlood, "utf8");
  console.log("Generated " + outDir + "/{package,types,operations}.blood (" + ir.operations.length + " ops)");
}

for (const t of TARGETS) {
  generateService(t.ir, t.outDir);
}
