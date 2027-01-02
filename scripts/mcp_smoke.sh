#!/usr/bin/env bash
# Manual smoke test for the Hearth MCP server over stdio.
#
# Usage:
#   HEARTH_API_TOKEN=hsk_... DATABASE_URL=postgresql://... scripts/mcp_smoke.sh
#
# The token must be active, carry read or write scope, and belong to a user who
# can access at least one property. Prints one PASS/FAIL line per check and
# exits non-zero when any check fails.
set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/.." && pwd)"
cd "$repo_root"

if [ -z "${HEARTH_API_TOKEN:-}" ]; then
  echo "FAIL  HEARTH_API_TOKEN is not set (create a read-scoped token in Settings → API tokens)." >&2
  echo "MCP smoke summary: 0 passed, 1 failed"
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "FAIL  node is not on PATH." >&2
  echo "MCP smoke summary: 0 passed, 1 failed"
  exit 1
fi

if [ ! -x "$repo_root/node_modules/.bin/tsx" ]; then
  echo "FAIL  node_modules/.bin/tsx is missing; run 'pnpm install' first." >&2
  echo "MCP smoke summary: 0 passed, 1 failed"
  exit 1
fi

SMOKE_REPO_ROOT="$repo_root" node --input-type=module <<'NODE'
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

const repoRoot = process.env.SMOKE_REPO_ROOT ?? process.cwd();
const child = spawn(resolve(repoRoot, "node_modules/.bin/tsx"), ["src/server/mcp/main.ts"], {
  cwd: repoRoot,
  env: process.env,
  stdio: ["pipe", "pipe", "pipe"],
});

let stderr = "";
child.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

const pending = new Map();
let nextId = 1;

const lines = createInterface({ input: child.stdout });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    stderr += `\n[non-JSON stdout] ${line}`;
    return;
  }
  if (typeof message.id !== "number") return;
  const entry = pending.get(message.id);
  if (!entry) return;
  pending.delete(message.id);
  clearTimeout(entry.timer);
  if (message.error) {
    entry.reject(new Error(`JSON-RPC ${message.error.code}: ${message.error.message}`));
  } else {
    entry.resolve(message.result);
  }
});

let exited = false;
const exitPromise = new Promise((resolveExit) => {
  child.once("exit", (code, signal) => {
    exited = true;
    resolveExit({ code, signal });
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(
        new Error(
          `server exited before response ${id} (code=${code}, signal=${signal}). stderr:\n${stderr}`,
        ),
      );
    }
    pending.clear();
  });
});
child.once("error", (error) => {
  stderr += `\nspawn error: ${error.message}`;
});

function request(method, params, timeoutMs = 15000) {
  const id = nextId++;
  const payload = JSON.stringify({
    jsonrpc: "2.0",
    id,
    method,
    ...(params === undefined ? {} : { params }),
  });
  return new Promise((resolveRequest, rejectRequest) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectRequest(new Error(`timed out waiting for ${method}. stderr:\n${stderr}`));
    }, timeoutMs);
    pending.set(id, { resolve: resolveRequest, reject: rejectRequest, timer });
    child.stdin.write(`${payload}\n`);
  });
}

function notify(method, params) {
  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      method,
      ...(params === undefined ? {} : { params }),
    })}\n`,
  );
}

async function callTool(name, args) {
  return request("tools/call", { name, arguments: args });
}

function parseToolJson(result) {
  const block = result?.content?.[0];
  if (block?.type !== "text" || typeof block.text !== "string") {
    throw new Error("tool response did not include a text block");
  }
  return JSON.parse(block.text);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS  ${name}`);
    return true;
  } catch (error) {
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

const results = [];
let listedTools = [];
let properties = [];

results.push(
  await check("initialize handshake", async () => {
    const result = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "hearth-mcp-smoke", version: "1.0.0" },
    });
    notify("notifications/initialized");
    assert(result?.protocolVersion === "2025-11-25", "unexpected protocol version");
    assert(result?.serverInfo?.name === "hearth", "server name is not hearth");
    assert(result?.capabilities?.tools, "tools capability missing");
    assert(result?.capabilities?.resources, "resources capability missing");
  }),
);

results.push(
  await check("tools/list exposes the 18 tools (14 read + 4 write)", async () => {
    const result = await request("tools/list");
    listedTools = Array.isArray(result?.tools) ? result.tools : [];
    assert(listedTools.length === 18, `expected 18 tools, got ${listedTools.length}`);
    assert(listedTools.some((tool) => tool.name === "get_overview"), "get_overview missing");
    assert(listedTools.some((tool) => tool.name === "search_items"), "search_items missing");
    assert(listedTools.some((tool) => tool.name === "create_item"), "create_item missing");
    assert(listedTools.some((tool) => tool.name === "create_project"), "create_project missing");
    assert(
      !listedTools.some((tool) => tool.name === "list_properties"),
      "list_properties should be merged into get_overview",
    );
    assert(
      !listedTools.some((tool) => tool.name === "list_maintenance_logs"),
      "list_maintenance_logs should be merged into list_maintenance",
    );
    const writeTools = new Set(["create_item", "update_item", "archive_item", "create_project"]);
    for (const tool of listedTools) {
      const isWrite = writeTools.has(tool.name);
      assert(
        tool.annotations?.readOnlyHint === !isWrite,
        `${tool.name} has an unexpected readOnlyHint`,
      );
      assert(tool.annotations?.openWorldHint === false, `${tool.name} is marked open-world`);
    }
  }),
);

results.push(
  await check("tools/call get_overview portfolio returns properties", async () => {
    const result = await callTool("get_overview", {});
    assert(result?.isError !== true, `tool returned error: ${JSON.stringify(result)}`);
    const payload = parseToolJson(result);
    assert(Array.isArray(payload.properties), "properties is not an array");
    assert(payload.properties.length > 0, "no accessible properties returned for this token");
    assert(typeof payload.properties[0]?.role === "string", "property role missing");
    assert(typeof payload.properties[0]?.memberCount === "number", "property memberCount missing");
    properties = payload.properties;
  }),
);

results.push(
  await check("tools/call search_items returns a paged result", async () => {
    const propertyId = properties[0]?.id;
    assert(typeof propertyId === "string", "no property id available from get_overview");
    const result = await callTool("search_items", { property_id: propertyId, limit: 5 });
    assert(result?.isError !== true, `tool returned error: ${JSON.stringify(result)}`);
    const payload = parseToolJson(result);
    assert(Array.isArray(payload.items), "items is not an array");
    assert(typeof payload.total === "number", "total is not a number");
    assert(typeof payload.page === "number", "page is not a number");
    assert(typeof payload.limit === "number", "limit is not a number");
  }),
);

results.push(
  await check("invalid tool input returns a structured validation error", async () => {
    const result = await callTool("search_items", {});
    assert(result?.isError === true, "expected isError: true");
    const payload = parseToolJson(result);
    assert(payload?.error?.code === "validation_error", "expected validation_error code");
    assert(payload?.error?.issues?.property_id, "expected property_id issue");
  }),
);

if (!exited) {
  try {
    child.stdin.end();
  } catch {
    // stdin may already be closed.
  }
  const graceful = await Promise.race([
    exitPromise.then(() => true),
    new Promise((resolveTimeout) => setTimeout(() => resolveTimeout(false), 3000)),
  ]);
  if (!graceful && !exited) {
    child.kill("SIGTERM");
    await Promise.race([
      exitPromise,
      new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2000)),
    ]);
  }
  if (!exited) child.kill("SIGKILL");
}

const passed = results.filter(Boolean).length;
const failed = results.length - passed;
console.log(`MCP smoke summary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  if (stderr.trim()) {
    console.error(`Server stderr:\n${stderr.trim()}`);
  }
  process.exit(1);
}
process.exit(0);
NODE
status=$?
exit "$status"
