/**
 * Hearth MCP server stdio entrypoint.
 *
 * Run from the repository root:
 *   HEARTH_API_TOKEN=hsk_... pnpm run --silent mcp
 *
 * stdout carries only newline-delimited JSON-RPC; diagnostics go to stderr.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pool } from "@/server/db";
import { McpAuthError, resolveMcpActor } from "./auth";
import { createHearthMcpServer } from "./server";

function writeStderr(message: string): void {
  try {
    process.stderr.write(`${message}\n`);
  } catch {
    // Ignore stderr write failures during shutdown.
  }
}

async function closePool(): Promise<void> {
  try {
    if (pool) await pool.end();
  } catch {
    // Pool may already be closed or never created.
  }
}

export async function runMcpServer(): Promise<void> {
  let actor;
  try {
    actor = await resolveMcpActor();
  } catch (error) {
    const message =
      error instanceof McpAuthError
        ? error.message
        : "Could not read configuration or connect to the database.";
    writeStderr(`Hearth MCP server failed to start: ${message}`);
    process.exitCode = 1;
    await closePool();
    return;
  }

  const server = createHearthMcpServer(actor);
  const transport = new StdioServerTransport();
  let shuttingDown = false;

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await server.close();
    } catch {
      // Best-effort transport close.
    }
    await closePool();
  };

  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });
  process.stdin.once("end", () => {
    void shutdown();
  });
  process.stdin.once("close", () => {
    void shutdown();
  });
  transport.onclose = () => {
    void shutdown();
  };
  transport.onerror = (error) => {
    writeStderr(`Hearth MCP server transport error: ${error.message}`);
  };

  try {
    await server.connect(transport);
  } catch (error) {
    writeStderr(
      `Hearth MCP server failed to start: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    process.exitCode = 1;
    await closePool();
    return;
  }

  writeStderr("Hearth MCP server ready on stdio.");
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath && fileURLToPath(import.meta.url) === entryPath) {
  void runMcpServer();
}
