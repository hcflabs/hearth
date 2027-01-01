import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { createItem } from "@/server/services/inventory/items";
import { createProperty } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";

const REPO_ROOT = process.cwd();
const SPEC_PATH = resolve(REPO_ROOT, "docs/mcp-server-spec.md");
const LATEST_PROTOCOL_VERSION = "2025-11-25";
const TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

interface SpecTool {
  name: string;
  description: string;
  inputSchema: unknown;
}

interface ToolResponse {
  isError?: boolean;
  content?: Array<{ type?: string; text?: string }>;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function parseSpecTools(): SpecTool[] {
  const spec = readFileSync(SPEC_PATH, "utf8");
  const section = spec.slice(
    spec.indexOf("## 5. Tools"),
    spec.indexOf("## 6. Resources"),
  );
  const pattern =
    /### 5\.\d+ `([^`]+)`\s+Description: ("(?:\\.|[^"\\])*")\s+Input schema:\s+```json\s+([\s\S]*?)```/g;
  const tools: SpecTool[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(section)) !== null) {
    const rawDescription = match[2]!.slice(1, -1).replace(/\s*\n\s*/g, " ");
    tools.push({
      name: match[1]!,
      description: JSON.parse(`"${rawDescription}"`) as string,
      inputSchema: JSON.parse(match[3]!) as unknown,
    });
  }
  return tools;
}

function parseToolJson(response: ToolResponse): Record<string, unknown> {
  const block = response.content?.[0];
  expect(block?.type).toBe("text");
  expect(typeof block?.text).toBe("string");
  return JSON.parse(block?.text ?? "{}") as Record<string, unknown>;
}

class McpStdioClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly exitPromise: Promise<number | null>;
  private readonly pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private nextId = 1;
  private stderr = "";

  constructor(environment: Record<string, string>) {
    this.child = spawn(
      resolve(REPO_ROOT, "node_modules/.bin/tsx"),
      ["src/server/mcp/main.ts"],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, ...environment },
        stdio: ["pipe", "pipe", "pipe"],
      },
    ) as ChildProcessWithoutNullStreams;

    const lines = createInterface({ input: this.child.stdout });
    lines.on("line", (line) => this.handleLine(line));
    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderr += chunk.toString();
    });

    this.exitPromise = new Promise<number | null>((resolveExit) => {
      this.child.once("exit", (code) => {
        resolveExit(code);
        for (const [id, request] of this.pending) {
          clearTimeout(request.timer);
          request.reject(
            new Error(
              `MCP server exited before responding to request ${id}. stderr:\n${this.stderr}`,
            ),
          );
        }
        this.pending.clear();
      });
    });

    this.child.once("error", (error) => {
      this.stderr += `\nspawn error: ${error.message}`;
    });
  }

  private handleLine(line: string): void {
    if (!line.trim()) return;
    let message: {
      id?: number;
      result?: unknown;
      error?: { code?: number; message?: string };
    };
    try {
      message = JSON.parse(line) as typeof message;
    } catch {
      this.stderr += `\n[non-JSON stdout] ${line}`;
      return;
    }
    if (typeof message.id !== "number") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(
        new Error(
          `JSON-RPC error ${String(message.error.code)}: ${String(message.error.message)}`,
        ),
      );
      return;
    }
    pending.resolve(message.result);
  }

  request(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<unknown> {
    const id = this.nextId;
    this.nextId += 1;
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      ...(params === undefined ? {} : { params }),
    });

    return new Promise<unknown>((resolveRequest, rejectRequest) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectRequest(
          new Error(
            `Timed out waiting for ${method}. stderr:\n${this.stderr}`,
          ),
        );
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolveRequest,
        reject: rejectRequest,
        timer,
      });
      this.child.stdin.write(`${payload}\n`);
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      method,
      ...(params === undefined ? {} : { params }),
    });
    this.child.stdin.write(`${payload}\n`);
  }

  callTool(name: string, args: Record<string, unknown>): Promise<ToolResponse> {
    return this.request("tools/call", { name, arguments: args }) as Promise<ToolResponse>;
  }

  async close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    try {
      this.child.stdin.end();
    } catch {
      // stdin may already be closed.
    }
    const graceful = await Promise.race([
      this.exitPromise.then(() => true),
      new Promise<boolean>((resolveTimeout) => {
        setTimeout(() => resolveTimeout(false), 3_000);
      }),
    ]);
    if (graceful) return;
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.kill("SIGTERM");
      await Promise.race([
        this.exitPromise,
        new Promise<void>((resolveTimeout) => {
          setTimeout(resolveTimeout, 2_000);
        }),
      ]);
    }
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.kill("SIGKILL");
    }
  }

  getStderr(): string {
    return this.stderr;
  }
}

interface TestUser {
  id: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeAdminUser(label: string): Promise<TestUser> {
  const id = `mcp-${label}-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email: `${id}@hearth.test`,
    role: "admin",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin: true } };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

let client: McpStdioClient;
let scopedClient: McpStdioClient | undefined;
let scopedToken: string;
let propertyId: string;
let propertyName: string;
let itemId: string;
let itemName: string;

beforeAll(async () => {
  await cleanup();
  const admin = await makeAdminUser("admin");

  const primary = await createProperty(admin.actor, {
    name: `MCP Stdio A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  const secondary = await createProperty(admin.actor, {
    name: `MCP Stdio B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(primary.id, secondary.id);
  propertyId = primary.id;
  propertyName = primary.name;

  itemName = `MCP Stdio Drill ${randomUUID().slice(0, 6)}`;
  const item = await createItem(admin.actor, primary.id, {
    name: itemName,
    condition: "good",
    status: "owned",
    quantity: 1,
    currentValueCents: 2500,
  });
  itemId = item.id;

  const { token } = await createTokenKey(admin.actor, {
    name: "mcp-stdio-integration",
    scopes: ["read:all"],
    propertyId: primary.id,
  });
  const { token: itemReaderToken } = await createTokenKey(admin.actor, {
    name: "mcp-stdio-item-reader",
    scopes: ["read:item"],
    propertyId: primary.id,
  });
  scopedToken = itemReaderToken;

  client = new McpStdioClient({ HEARTH_API_TOKEN: token });
});

afterAll(async () => {
  await client?.close();
  await scopedClient?.close();
  await cleanup();
  await pool.end();
});

describe("MCP server over stdio", () => {
  it("completes initialize, exposes the spec tool surface, and calls tools end-to-end", async () => {
    const initialized = (await client.request("initialize", {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "hearth-test-client", version: "1.0.0" },
    })) as {
      protocolVersion?: string;
      capabilities?: Record<string, unknown>;
      serverInfo?: { name?: string; version?: string };
    };
    client.notify("notifications/initialized");

    expect(initialized.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
    expect(initialized.serverInfo?.name).toBe("hearth");
    expect(initialized.capabilities).toMatchObject({
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    });
    expect(initialized.capabilities?.prompts).toBeUndefined();

    const specTools = parseSpecTools();
    expect(specTools).toHaveLength(14);

    const toolsResponse = (await client.request("tools/list")) as {
      tools?: Array<{
        name?: string;
        description?: string;
        inputSchema?: unknown;
        annotations?: unknown;
      }>;
    };
    const listedTools = toolsResponse.tools ?? [];
    expect(listedTools.map((tool) => tool.name)).toEqual(
      specTools.map((tool) => tool.name),
    );

    for (const expected of specTools) {
      const actual = listedTools.find((tool) => tool.name === expected.name);
      expect(actual, `Tool ${expected.name} missing from tools/list`).toBeDefined();
      expect(
        normalizeWhitespace(actual?.description ?? ""),
        `Description drifted for ${expected.name}`,
      ).toBe(normalizeWhitespace(expected.description));
      expect(actual?.inputSchema, `Input schema drifted for ${expected.name}`).toEqual(
        expected.inputSchema,
      );
      expect(actual?.annotations, `Annotations drifted for ${expected.name}`).toEqual(
        TOOL_ANNOTATIONS,
      );
    }

    const resourcesResponse = (await client.request("resources/list")) as {
      resources?: Array<{ uri?: string; name?: string }>;
    };
    expect(resourcesResponse.resources?.map((resource) => resource.uri)).toEqual([]);

    const templatesResponse = (await client.request("resources/templates/list")) as {
      resourceTemplates?: Array<{ uriTemplate?: string; name?: string }>;
    };
    expect(
      templatesResponse.resourceTemplates?.map((template) => template.uriTemplate),
    ).toEqual(["hearth://properties/{propertyId}/taxonomy"]);

    const propertiesResponse = await client.callTool("get_overview", {});
    expect(propertiesResponse.isError).not.toBe(true);
    const propertiesPayload = parseToolJson(propertiesResponse) as {
      properties?: Array<Record<string, unknown>>;
    };
    expect(propertiesPayload.properties?.map((property) => property.id)).toEqual([
      propertyId,
    ]);
    expect(propertiesPayload.properties?.[0]).toMatchObject({
      id: propertyId,
      name: propertyName,
      role: "admin",
      inventoryCount: 1,
    });

    const searchResponse = await client.callTool("search_items", {
      property_id: propertyId,
      q: itemName,
    });
    expect(searchResponse.isError).not.toBe(true);
    const searchPayload = parseToolJson(searchResponse) as {
      items?: Array<Record<string, unknown>>;
      total?: number;
      page?: number;
      limit?: number;
    };
    expect(searchPayload).toMatchObject({ total: 1, page: 1, limit: 50 });
    expect(searchPayload.items).toHaveLength(1);
    expect(searchPayload.items?.[0]).toMatchObject({
      id: itemId,
      propertyId,
      name: itemName,
    });

    const invalidResponse = await client.callTool("search_items", {});
    expect(invalidResponse.isError).toBe(true);
    expect(parseToolJson(invalidResponse)).toEqual({
      error: {
        code: "validation_error",
        message: "Please check the highlighted fields.",
        issues: { property_id: ["Required."] },
      },
    });

    expect(client.getStderr()).toContain("Hearth MCP server ready on stdio.");
  }, 20_000);

  it("enforces per-type scopes at the protocol boundary before tool and resource loaders run", async () => {
    scopedClient = new McpStdioClient({ HEARTH_API_TOKEN: scopedToken });
    await scopedClient.request("initialize", {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "hearth-scoped-test-client", version: "1.0.0" },
    });
    scopedClient.notify("notifications/initialized");

    const searchResponse = await scopedClient.callTool("search_items", {
      property_id: propertyId,
      q: itemName,
    });
    expect(searchResponse.isError).not.toBe(true);
    const searchPayload = parseToolJson(searchResponse) as {
      items?: Array<Record<string, unknown>>;
    };
    expect(searchPayload.items?.[0]?.id).toBe(itemId);

    const projectsResponse = await scopedClient.callTool("list_projects", {
      property_id: propertyId,
    });
    expect(projectsResponse.isError).toBe(true);
    expect(parseToolJson(projectsResponse)).toEqual({
      error: {
        code: "insufficient_scope",
        message: expect.stringContaining("read:project"),
        required_scopes: ["read:project"],
        missing_scopes: ["read:project"],
      },
    });

    const getItemResponse = await scopedClient.callTool("get_item", { item_id: itemId });
    expect(getItemResponse.isError).toBe(true);
    const getItemPayload = parseToolJson(getItemResponse) as {
      error: {
        code: string;
        required_scopes: string[];
        missing_scopes: string[];
      };
    };
    expect(getItemPayload.error.code).toBe("insufficient_scope");
    expect(getItemPayload.error.required_scopes).toEqual([
      "read:item",
      "read:loan",
      "read:maintenance_plan",
      "read:maintenance_log",
    ]);
    expect(getItemPayload.error.missing_scopes).toEqual([
      "read:loan",
      "read:maintenance_plan",
      "read:maintenance_log",
    ]);
    expect(JSON.stringify(getItemPayload)).not.toContain(itemName);

    const propertiesResponse = await scopedClient.callTool("get_overview", {});
    expect(propertiesResponse.isError).toBe(true);
    const propertiesPayload = parseToolJson(propertiesResponse) as {
      error: { code: string; missing_scopes: string[] };
    };
    expect(propertiesPayload.error.code).toBe("insufficient_scope");
    expect(propertiesPayload.error.missing_scopes).toEqual([
      "read:property",
      "read:property_member",
      "read:maintenance_plan",
      "read:loan",
      "read:project",
      "read:task",
      "read:audit",
    ]);
    expect(JSON.stringify(propertiesPayload)).not.toContain(propertyName);

    await expect(
      scopedClient.request("resources/read", {
        uri: `hearth://properties/${propertyId}/taxonomy`,
      }),
    ).rejects.toThrow(/insufficient_scope/);
    await expect(
      scopedClient.request("resources/read", { uri: "hearth://system/status" }),
    ).rejects.toThrow(/not_found/);
  }, 20_000);
});
