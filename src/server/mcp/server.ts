import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  type CallToolResult,
  type Resource,
  type ResourceTemplate,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { Actor } from "@/server/auth/types";
import packageInfo from "../../../package.json";
import { errorPayload, errorResult, mapError } from "./errors";
import { readResourcePayload, TOOL_HANDLERS } from "./handlers";
import {
  RESOURCE_TEMPLATES,
  RESOURCES,
  TOOL_DEFINITIONS,
} from "./schemas";
import { scrubSecrets } from "./scrub";
import { validateToolInput } from "./validate";

export interface ToolLogEntry {
  tool: string;
  durationMs: number;
  actorUserId: string;
  errorCode?: string;
}

function logToolCall(entry: ToolLogEntry): void {
  try {
    const payload: Record<string, unknown> = {
      level: entry.errorCode ? "warn" : "info",
      component: "mcp",
      event: "tools/call",
      tool: entry.tool.slice(0, 100),
      durationMs: entry.durationMs,
      actorUserId: entry.actorUserId,
      ...(entry.errorCode ? { errorCode: entry.errorCode } : {}),
    };
    process.stderr.write(`${JSON.stringify(payload)}\n`);
  } catch {
    // Never let logging failures interfere with protocol responses.
  }
}

/**
 * Builds the Hearth MCP server for one authenticated actor. All tool and
 * resource handlers are thin adapters over existing Hearth service functions.
 */
export function createHearthMcpServer(actor: Actor): Server {
  const server = new Server(
    { name: "hearth", version: packageInfo.version },
    {
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOL_DEFINITIONS as unknown as Tool[],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = typeof request.params.name === "string" ? request.params.name : "";
    const startedAt = Date.now();
    const validation = validateToolInput(name, request.params.arguments);

    if (!validation.ok) {
      logToolCall({
        tool: name,
        durationMs: Date.now() - startedAt,
        actorUserId: actor.userId,
        errorCode: "validation_error",
      });
      return errorResult({
        code: "validation_error",
        message: "Please check the highlighted fields.",
        issues: validation.issues,
      });
    }

    const handler = TOOL_HANDLERS[name];
    if (!handler) {
      logToolCall({
        tool: name,
        durationMs: Date.now() - startedAt,
        actorUserId: actor.userId,
        errorCode: "validation_error",
      });
      return errorResult({
        code: "validation_error",
        message: `Unknown tool: ${name.slice(0, 100)}`,
      });
    }

    try {
      const result = await handler(actor, validation.value);
      const safe = scrubSecrets(result);
      logToolCall({
        tool: name,
        durationMs: Date.now() - startedAt,
        actorUserId: actor.userId,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(safe) }],
      } satisfies CallToolResult;
    } catch (error) {
      const info = mapError(error);
      logToolCall({
        tool: name,
        durationMs: Date.now() - startedAt,
        actorUserId: actor.userId,
        errorCode: info.code,
      });
      return errorResult(info);
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: RESOURCES as unknown as Resource[],
  }));

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: RESOURCE_TEMPLATES as unknown as ResourceTemplate[],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = request.params.uri;
    try {
      const { mimeType, payload } = await readResourcePayload(actor, uri);
      return {
        contents: [
          {
            uri,
            mimeType,
            text: JSON.stringify(scrubSecrets(payload)),
          },
        ],
      };
    } catch (error) {
      const info = mapError(error);
      throw new McpError(
        ErrorCode.InvalidParams,
        JSON.stringify(errorPayload(info)),
        errorPayload(info),
      );
    }
  });

  return server;
}
