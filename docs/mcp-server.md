# Hearth MCP server

Hearth ships a read-only [Model Context Protocol](https://modelcontextprotocol.io/)
(MCP) server over **stdio** so local AI clients can ask about your household's
Hearth data. This guide covers prerequisites, startup, client configuration,
all settings, and troubleshooting. For the exact tool schemas, authorization
rules, and v1 scope, see
[`docs/mcp-server-spec.md`](mcp-server-spec.md).

## What the server exposes

The server uses MCP protocol revision `2025-11-25` (older client revisions
supported by the official SDK are negotiated during `initialize`) and exposes
16 read-only tools plus 2 read-only resources. Every tool is annotated
`readOnlyHint: true`; v1 has no write tools.

### Tools

| Tool | Purpose |
| --- | --- |
| `list_properties` | List properties the token can access, with role, counts, and total inventory value. Use the returned `id` as `property_id`. |
| `get_overview` | Household or portfolio overview: inventory totals (per-property `totalValueCents` and totals by currency), alerts, overdue tasks, recent audit activity. |
| `search_items` | Search/filter inventory items by text, location, category, status, condition, tag, warranty window, value, and more. |
| `get_item` | One item with its links, loans, maintenance plans, and 20 most recent maintenance logs. |
| `list_maintenance` | Maintenance plans for a property, filtered by due state or item. |
| `list_maintenance_logs` | Recent maintenance log entries for a property or item. |
| `list_loans` | Item loans for a property, filtered by open/returned/overdue or item. |
| `list_projects` | Projects with budget/actual/remaining summaries. |
| `get_project` | One project with its tasks and expenses. |
| `list_metrics` | Metric definitions with latest value and target delta. |
| `get_metric_data` | Bucketed metric series or raw readings. |
| `list_datasets` | Datasets with typed column schemas and row counts. |
| `query_dataset` | One page of rows from a dataset. |
| `list_attachments` | Attachment metadata (no file bytes or thumbnails). |
| `list_audit_events` | Audit events; non-admins must pass `property_id`. |
| `get_insurance_report` | Valuation/insurance schedule grouped by category, location, or currency. |

### Resources

| URI | Name | Notes |
| --- | --- | --- |
| `hearth://properties/{propertyId}/taxonomy` | `property_taxonomy` | Locations, categories, and custom field definitions for a property. |
| `hearth://system/status` | `system_status` | Non-secret configuration summary; requires an admin token. |

For descriptions, JSON Schemas, return shapes, and error codes, use
[`docs/mcp-server-spec.md`](mcp-server-spec.md) (sections 5–8).

## Prerequisites

- Node.js 22 or newer and npm 10 or newer.
- A checkout of this repository and dependencies installed with `npm ci`.
- A reachable PostgreSQL 16 database with the Drizzle migrations applied.
- A Hearth user who is a member of at least one property.
- A Hearth API token (`hsk_…`) created in **Settings → API token keys**.
  Use a **`read` scoped** token, and bind it to a single property for least
  privilege. Do not use a `write` token unless you need one for other scripts.

The MCP server runs from source with the repo's `tsx` dependency; you do not
need to run `npm run build` to use it.

## Install and set up

From a fresh clone:

```bash
git clone https://github.com/hcflabs/hearth.git
cd hearth
cp .env.example .env
```

Edit `.env` and set real values for the required keys — at minimum
`DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ characters), and `BETTER_AUTH_URL`.
Then install dependencies, start Postgres, and apply migrations:

```bash
npm ci
docker compose up -d db
npm run db:migrate
```

If you use another Postgres instance, point `DATABASE_URL` at it instead of
starting the Compose `db` service.

### Create an API token

1. Start the app (`npm run dev`) and sign in, or use an existing signed-in
   session.
2. Open **Settings → API token keys** and choose **Create API key**.
3. Give it a name, select the **read** scope, and optionally choose the
   property it should be limited to.
4. Copy the `hsk_…` value; it is shown once and cannot be retrieved again.

The token belongs to the signed-in user and can only read properties that user
can access. A property-bound token is confined to that property even if the
user is an app admin. The token is supplied to the MCP server as
`HEARTH_API_TOKEN`; it is not passed on individual tool calls.

## Start the server

The server reads configuration from the **process environment**. It does not
load `.env` automatically, and it accepts no command-line options or config
file.

For manual runs from the repository root, export `.env` and your token first:

```bash
set -a
. ./.env
set +a
export HEARTH_API_TOKEN="hsk_REPLACE_WITH_YOUR_API_TOKEN"
```

Start the server over stdio with:

```bash
npm run --silent mcp
```

`--silent` matters: without it, `npm` prints its `> hearth@… mcp` banner to
stdout, which corrupts the JSON-RPC stream. `npm run --silent mcp` is
equivalent to running the repo-local binary directly from the repo root:

```bash
./node_modules/.bin/tsx src/server/mcp/main.ts
```

stdout carries only newline-delimited JSON-RPC messages. Server diagnostics,
including the `Hearth MCP server ready on stdio.` message, go to stderr. The
server exits non-zero with a plain stderr message if
`HEARTH_API_TOKEN` is missing or invalid, or if the database is unreachable.

## Connect an AI client

MCP clients launch the server as a subprocess. Use an **absolute path** to the
repository in `--prefix`; clients do not all support a `cwd` option, and
`npm --prefix` sets the working directory for the `mcp` script so TypeScript
path aliases resolve correctly. Replace the path and placeholder values.

### `mcpServers` JSON (Claude Desktop, Claude Code, Cursor, Windsurf, Cline, …)

Use this block in the client's MCP configuration file (for example
`claude_desktop_config.json`, a project `.mcp.json` for Claude Code, or
`.cursor/mcp.json` for Cursor):

```json
{
  "mcpServers": {
    "hearth": {
      "command": "npm",
      "args": ["--prefix", "/absolute/path/to/hearth", "run", "--silent", "mcp"],
      "env": {
        "DATABASE_URL": "postgresql://hearth:REPLACE_WITH_DB_PASSWORD@localhost:5432/hearth",
        "BETTER_AUTH_SECRET": "REPLACE_WITH_AT_LEAST_32_RANDOM_CHARACTERS",
        "BETTER_AUTH_URL": "http://localhost:3000",
        "HEARTH_API_TOKEN": "hsk_REPLACE_WITH_YOUR_API_TOKEN"
      }
    }
  }
}
```

If the client does not inherit your `PATH`, replace `"npm"` with the absolute
path to npm (`command -v npm`).

### VS Code (`mcp.json`)

VS Code uses a `"servers"` object and an explicit `"type": "stdio"`:

```json
{
  "servers": {
    "hearth": {
      "type": "stdio",
      "command": "npm",
      "args": ["--prefix", "/absolute/path/to/hearth", "run", "--silent", "mcp"],
      "env": {
        "DATABASE_URL": "postgresql://hearth:REPLACE_WITH_DB_PASSWORD@localhost:5432/hearth",
        "BETTER_AUTH_SECRET": "REPLACE_WITH_AT_LEAST_32_RANDOM_CHARACTERS",
        "BETTER_AUTH_URL": "http://localhost:3000",
        "HEARTH_API_TOKEN": "hsk_REPLACE_WITH_YOUR_API_TOKEN"
      }
    }
  }
}
```

Keep client configuration files that contain a real token out of version
control (they are user-local configuration by default in most clients; add
project-level `.mcp.json` to `.gitignore` if you commit it). On POSIX systems,
restrict permissions with `chmod 600` on the config file.

## Environment variables and configuration

All settings are environment variables. There are no other configuration
files or CLI flags. `src/server/config.ts` validates the application schema at
process startup; `.env.example` lists safe placeholders for every application
key. `HEARTH_API_TOKEN` is specific to the MCP server and is not part of the
Next.js config schema.

### Required for the MCP server

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `HEARTH_API_TOKEN` | Yes | — | Raw Hearth API token (`hsk_…`). Must be active, have `read` or `write` scope, and belong to a user who can access at least one property. |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string (`postgresql://…`). |
| `BETTER_AUTH_SECRET` | Yes | — | Session signing secret; at least 32 characters. |
| `BETTER_AUTH_URL` | Yes | — | Public base URL Better Auth uses for callbacks/cookies. |

### Application settings (validated by `src/server/config.ts`)

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `APP_URL` | No | `http://localhost:3000` | Canonical URL the app is served from. |
| `NEXT_PUBLIC_APP_NAME` | No | `Hearth` | Product name shown in the title and emails. |
| `NODE_ENV` | No | `development` | `development`, `test`, or `production`. |
| `PORT` | No | `3000` | Port the Next.js server listens on. |
| `ALLOW_SIGNUP` | No | `false` | Allow self-service sign-up. |
| `INITIAL_ADMIN_EMAIL` | No | unset | Bootstrap admin email created on first run when no users exist. |
| `INITIAL_ADMIN_PASSWORD` | No | unset | Password for the bootstrap admin. |
| `DEFAULT_CURRENCY` | No | `USD` | Default ISO 4217 currency for new properties. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | unset | Enable Google OAuth when both are set. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | No | unset | Enable GitHub OAuth when both are set. |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` | No | unset | Enable Microsoft Entra OAuth when set. |
| `MICROSOFT_TENANT_ID` | No | unset | Entra tenant id; leave unset for common/multi-tenant. |
| `UPLOAD_DIR` | No | `/data/uploads` | Persistent directory for attachments and thumbnails. |
| `MAX_UPLOAD_MB` | No | `25` | Maximum accepted upload size in MB. |
| `IMPORT_MAX_ROWS` | No | `10000` | Maximum rows per CSV/JSON import. |
| `MAINTENANCE_UPCOMING_DAYS` | No | `30` | Look-ahead window for upcoming maintenance. |
| `WARRANTY_ALERT_DAYS` | No | `90` | Look-ahead window for expiring warranties. |
| `EXPIRY_ALERT_DAYS` | No | `30` | Look-ahead window for expiring items. |
| `VACCINATION_ALERT_DAYS` | No | `30` | Look-ahead window for upcoming pet vaccinations. |
| `SMTP_URL` | No | unset | SMTP connection string; when unset, invite/reset links are shown in-app. |
| `MAIL_FROM` | No | unset | Verified From address for outgoing mail (with `SMTP_URL`). |
| `DEMO_MODE` | No | `false` | Use bundled demo data with an in-process database; leave `false` for the MCP server. |
| `BASE_PATH` | No | empty | Base path for static GitHub Pages builds (`npm run build:static`). |

When `DEMO_MODE=true`, missing `DATABASE_URL`, `BETTER_AUTH_SECRET`, and
`BETTER_AUTH_URL` are filled with demo defaults. That mode uses an in-memory
demo database, so API tokens will not verify against a real Hearth database;
keep `DEMO_MODE=false` for MCP use.

Token scopes and property binding provide the MCP-specific configuration:
`read` is enough for every v1 tool; an optional property binding restricts
every call and even `list_properties` to that property. The
`hearth://system/status` resource additionally requires an app-admin user.

## Troubleshooting

### stdio/stdout pollution

Every line the server writes to stdout must be a single JSON-RPC message. If a
client reports invalid JSON, a parse error during startup, or drops the
connection after `initialize`:

- Use `npm run --silent mcp` (or the direct `tsx` command). Plain
  `npm run mcp` prints an npm banner to stdout before the server starts.
- Do not add `console.log` to server code; diagnostics belong on stderr.
- Check for non-JSON stdout in your client's server log. To see the stream
  yourself, run the manual check below and confirm the only stdout line is a
  JSON object.

### Routing: configuration errors

`Invalid environment configuration: DATABASE_URL: ... received undefined` means
the environment variables were not passed to the server process. The server
does not read `.env` on its own: export `.env` for manual commands (`set -a;
. ./.env; set +a`) or put the variables in the client's `env` block.

`Hearth MCP server failed to start: HEARTH_API_TOKEN is not set...` means the
token is missing from that same process environment.

### Missing dependencies

`node_modules/.bin/tsx is missing; run 'npm ci' first`, `Cannot find module
'@modelcontextprotocol/sdk/...'`, or `Cannot find module '@/server/db'` means
dependencies are missing or the server was started outside the repo root.

- Run `npm ci` in the repository root.
- Use the absolute `--prefix` form shown above, or run the direct `tsx`
  command from the repository root.
- Confirm Node.js 22+ is installed and on the client's `PATH`; if a GUI client
  uses a different `PATH`, use an absolute path for `npm` and `node`.

### Token and data-access errors

- `HEARTH_API_TOKEN is invalid, revoked, expired, or belongs to a banned user.`
  — create a new read-scoped token in **Settings → API token keys** and update
  the client config. Revoking a key or banning its user invalidates it
  immediately.
- `HEARTH_API_TOKEN needs read or write scope.` — create the token with the
  `read` scope (recommended) or `write`.
- `Could not verify HEARTH_API_TOKEN. Check DATABASE_URL and that the database
  is reachable.` — check that Postgres is running, `DATABASE_URL` points at it,
  and `npm run db:migrate` has been applied. If the web app is running,
  `curl http://localhost:3000/api/health` should report a healthy database.
- `{"error":{"code":"forbidden",...}}` — the token's user lacks the required
  role or access. For `hearth://system/status` the user must be an app admin;
  for `list_audit_events`, non-admins must pass a `property_id`.
- `{"error":{"code":"not_found",...}}` — the requested entity does not exist,
  or the token is property-bound and you passed a different `property_id`.
  Hearth intentionally uses `not_found`/`forbidden` without revealing whether
  another property exists.
- An empty `list_properties` result means the token's user has no property
  memberships (or no membership on the bound property). Ask a property owner
  to add the user or create the token for a member with access.

### Verify the server is responding

First confirm the handshake works from the repository root:

```bash
set -a
. ./.env
set +a
export HEARTH_API_TOKEN="hsk_REPLACE_WITH_YOUR_API_TOKEN"
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"hearth-check","version":"1.0.0"}}}' \
  | npm run --silent mcp
```

On success, stdout contains a JSON object with `"protocolVersion":"2025-11-25"`,
`"serverInfo":{"name":"hearth",...}`, and capabilities for `tools` and
`resources`; stderr contains `Hearth MCP server ready on stdio.`. A non-zero
exit with a stderr message describes the startup problem.

For a fuller end-to-end check, run the smoke-test script in
[`scripts/mcp_smoke.sh`](../scripts/mcp_smoke.sh) (or `npm run mcp:smoke` with
the same environment). It starts the server over
stdio, performs the handshake, lists tools, calls `list_properties` and
`search_items`, checks structured validation errors, and prints a PASS/FAIL
summary:

```bash
set -a
. ./.env
set +a
HEARTH_API_TOKEN="hsk_REPLACE_WITH_YOUR_API_TOKEN" scripts/mcp_smoke.sh
```

It exits non-zero on failure. It requires the token's user to have access to
at least one property; otherwise the `list_properties` check fails. The
automated cover for the same surface lives in
[`tests/unit/mcp-surface.test.ts`](../tests/unit/mcp-surface.test.ts),
[`tests/unit/mcp-handlers.test.ts`](../tests/unit/mcp-handlers.test.ts), and
[`tests/integration/mcp-stdio.test.ts`](../tests/integration/mcp-stdio.test.ts),
and is run by `npm test`.

For the full tool contracts, schemas, authorization rules, and out-of-scope
list, see [`docs/mcp-server-spec.md`](mcp-server-spec.md).
