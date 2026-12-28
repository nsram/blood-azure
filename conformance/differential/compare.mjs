#!/usr/bin/env node
// Compares compiled Blood differential runner wire output against Distilled PR #4025 golden vectors.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const oraclePath = path.join(root, "conformance/differential/vectors/distilled-oracle.json");
const binPath = process.argv[2];
if (!binPath) {
  console.error("usage: compare.mjs <differential-runner-binary>");
  process.exit(2);
}

const oracle = JSON.parse(fs.readFileSync(oraclePath, "utf8"));
const raw = execFileSync(binPath, { encoding: "utf8" });
const actual = JSON.parse(raw);

const byOp = new Map(actual.operations.map((o) => [o.operation_id, o]));
let failures = 0;
let exactMatches = 0;
let documentedDivergences = 0;

function fail(opId, msg) {
  console.error(`FAIL [${opId}]: ${msg}`);
  failures++;
}

for (const exp of oracle.operations) {
  const got = byOp.get(exp.operationId);
  if (!got) {
    fail(exp.operationId, "missing from Blood differential runner output");
    continue;
  }
  if (!got.decoded_ok) {
    fail(exp.operationId, `response decoding failed: ${got.decoded_summary}`);
  }
  if (got.method !== exp.expectedMethod) {
    fail(exp.operationId, `method mismatch: got ${got.method}, expected ${exp.expectedMethod}`);
  }

  const u = new URL(got.url);
  if (u.pathname !== exp.expectedPath) {
    fail(exp.operationId, `path mismatch: got ${u.pathname}, expected ${exp.expectedPath}`);
  }

  // Scope / audience check
  if (got.scope !== exp.expectedAudience) {
    fail(exp.operationId, `scope mismatch: got ${got.scope}, expected ${exp.expectedAudience}`);
  }

  // Headers map (lowercased)
  const hMap = new Map(got.headers.map((h) => [h.name.toLowerCase(), h.value]));
  if (hMap.get("authorization") !== "Bearer <redacted>") {
    fail(exp.operationId, "missing Authorization Bearer header");
  }
  for (const [hk, hv] of Object.entries(exp.expectedFixedHeaders || {})) {
    if (hMap.get(hk.toLowerCase()) !== hv) {
      fail(exp.operationId, `header ${hk} mismatch: got ${hMap.get(hk.toLowerCase())}, expected ${hv}`);
    }
  }

  // Query parameters
  for (const [qk, qv] of Object.entries(exp.expectedFixedQuery || {})) {
    if (u.searchParams.get(qk) !== qv) {
      fail(exp.operationId, `fixed query ${qk} mismatch: got ${u.searchParams.get(qk)}, expected ${qv}`);
    }
  }
  for (const [qk, qv] of Object.entries(exp.expectedExtraQuery || {})) {
    if (u.searchParams.get(qk) !== qv) {
      fail(exp.operationId, `query ${qk} mismatch: got ${u.searchParams.get(qk)}, expected ${qv}`);
    }
  }

  // API version check (query or header)
  const gotApiVer = exp.apiVersionLocation === "query"
    ? u.searchParams.get("api-version")
    : hMap.get("x-ms-version");
  if (gotApiVer !== exp.bloodApiVersion) {
    fail(exp.operationId, `api-version mismatch: got ${gotApiVer}, expected ${exp.bloodApiVersion}`);
  }

  // Serialized request body checks
  for (const needle of exp.expectedBodyContains || []) {
    if (!got.body.includes(needle)) {
      fail(exp.operationId, `body missing expected substring ${JSON.stringify(needle)}; got ${JSON.stringify(got.body)}`);
    }
  }

  if (exp.documentedDivergence) {
    documentedDivergences++;
  } else {
    exactMatches++;
  }
}

// Pagination checks
const wantPag = [
  { name: "arm_next_link", total_items: 2, page_requests: 2 },
  { name: "storage_next_marker", total_items: 2, page_requests: 2 },
  { name: "keyvault_next_link", total_items: 2, page_requests: 2 },
];
const pagByName = new Map(actual.pagination.map((p) => [p.name, p]));
for (const wp of wantPag) {
  const gp = pagByName.get(wp.name);
  if (!gp || gp.total_items !== wp.total_items || gp.page_requests !== wp.page_requests) {
    fail(`pagination:${wp.name}`, `got ${JSON.stringify(gp)}, expected ${JSON.stringify(wp)}`);
  }
}

// Error mapping checks
const wantErrs = [
  { name: "arm_404_json", kind: "Service", status: 404, code: "ResourceGroupNotFound" },
  { name: "keyvault_404_json", kind: "Service", status: 404, code: "SecretNotFound" },
  { name: "blob_409_xml", kind: "Service", status: 409, code: "ContainerAlreadyExists" },
  { name: "queue_404_xml", kind: "Service", status: 404, code: "QueueNotFound" },
];
const errByName = new Map(actual.errors.map((e) => [e.name, e]));
for (const we of wantErrs) {
  const ge = errByName.get(we.name);
  if (!ge || ge.kind !== we.kind || ge.status !== we.status || ge.code !== we.code) {
    fail(`error:${we.name}`, `got ${JSON.stringify(ge)}, expected ${JSON.stringify(we)}`);
  }
}

console.log(`Distilled differential oracle (${oracle.distilledCommit.slice(0, 12)}):`);
console.log(`  operations verified: ${oracle.operations.length}/24 (exact: ${exactMatches}, documented Microsoft-over-Distilled divergences: ${documentedDivergences})`);
console.log(`  pagination verified: ${wantPag.length}/${wantPag.length}`);
console.log(`  error mapping verified: ${wantErrs.length}/${wantErrs.length}`);
console.log(`  unexplained mismatches: ${failures}`);

if (failures > 0) {
  process.exit(1);
}
console.log("DIFFERENTIAL_ORACLE_OK");
