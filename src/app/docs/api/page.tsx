import Link from "next/link";

export const metadata = {
  title: "API — Hearth",
  description: "How to use the Hearth HTTP API safely.",
};

const endpoints: Array<{ method: string; path: string; note: string }> = [
  { method: "GET", path: "/api/health", note: "Liveness and database check." },
  { method: "GET", path: "/api/v1/properties", note: "List homes you can access." },
  { method: "POST", path: "/api/v1/properties", note: "Create a home (admin)." },
  { method: "GET", path: "/api/v1/properties/:id", note: "Read a home." },
  { method: "GET", path: "/api/v1/properties/:id/value", note: "Total inventory value for a home." },
  { method: "GET", path: "/api/v1/properties/:id/overview", note: "Household overview with totals and alerts." },
  { method: "GET", path: "/api/v1/overview", note: "Portfolio overview across your homes." },
  { method: "GET", path: "/api/v1/properties/:id/items", note: "List inventory items." },
  { method: "POST", path: "/api/v1/properties/:id/items", note: "Create an item (editor)." },
  { method: "GET", path: "/api/v1/templates", note: "List built-in item templates, their metadata fields, and default maintenance rules." },
  { method: "GET", path: "/api/v1/templates/:templateId", note: "Read one template and the inherited common item fields." },
  { method: "POST", path: "/api/v1/properties/:id/items/from-template", note: "Create an item from a template with validated metadata and inherited maintenance alerts (editor)." },
  { method: "GET", path: "/api/v1/items/:id", note: "Read an item." },
  { method: "GET", path: "/api/v1/items/:id/maintenance-alerts", note: "List maintenance alerts linked to an item." },
  { method: "PATCH", path: "/api/v1/items/:id", note: "Update an item (editor)." },
  { method: "DELETE", path: "/api/v1/items/:id", note: "Archive or purge an item." },
  { method: "GET", path: "/api/v1/properties/:id/projects", note: "List projects." },
  { method: "GET", path: "/api/v1/properties/:id/metrics", note: "List metrics." },
  { method: "GET", path: "/api/v1/properties/:id/datasets", note: "List datasets." },
  { method: "GET", path: "/api/v1/properties/:propertyId/booklets", note: "List saved share-booklet drafts." },
  { method: "POST", path: "/api/v1/properties/:propertyId/booklets", note: "Create a share-booklet draft selection." },
  { method: "GET", path: "/api/v1/properties/:propertyId/booklets/source", note: "Shareable room, design, and metric options." },
  { method: "POST", path: "/api/v1/properties/:propertyId/booklets/preview", note: "Preview a redacted share booklet." },
  { method: "GET", path: "/api/v1/properties/:propertyId/booklets/:bookletId", note: "Read or revise a saved booklet draft." },
  { method: "GET", path: "/api/v1/export/:propertyId", note: "Download a full JSON bundle." },
  { method: "GET", path: "/api/v1/export/:propertyId/csv/:module", note: "Download a CSV export." },
  { method: "POST", path: "/api/v1/import/:propertyId", note: "Dry-run or commit a CSV or bundle import." },
  { method: "GET", path: "/api/v1/tokens", note: "List your API keys." },
  { method: "POST", path: "/api/v1/tokens", note: "Create an API key (shown once)." },
];

export default function ApiDocsPage() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl px-6 py-12 font-sans">
      <p className="text-sm uppercase tracking-[0.18em] text-muted-foreground">Hearth</p>
      <h1 className="mt-2 font-display text-4xl text-foreground">API guide</h1>
      <p className="mt-3 text-muted-foreground">
        Everything in Hearth is available over a small JSON API. Send either your
        session cookie or an API key as a bearer token.
      </p>

      <section className="mt-8 rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-xl">Authentication</h2>
        <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">
{`curl -H "Authorization: Bearer hsk_…" \\\n  http://localhost:3000/api/v1/properties`}
        </pre>
        <p className="mt-3 text-sm text-muted-foreground">
          API keys are created in Settings → API token keys. Each key carries canonical
          scopes like <code>read:item</code>, <code>write:item</code>,{" "}
          <code>read:all</code>, or <code>write:all</code>; new keys default to read-only
          (<code>read:all</code>), a <code>write:&lt;type&gt;</code> scope also includes read
          access for that type, and write access is always opt-in per object type. These
          scopes are enforced on every API route — records, lists, aggregates, overview,
          pets, attachments, exports, and imports — as well as on MCP tools. A key scoped to
          one home cannot touch another, and pet access needs an account-wide key. Signed-in
          browser sessions are not limited by key scopes.
        </p>
      </section>

      <section className="mt-6 rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-xl">Responses</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Errors always look like this, with a matching HTTP status:
        </p>
        <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">
{`{ "error": { "code": "forbidden", "message": "You don't have access to this property." } }`}
        </pre>
        <p className="mt-3 text-sm text-muted-foreground">
          A key missing a required scope is refused before any record is looked up, with{" "}
          <code>insufficient_scope</code> and the scopes it needs:
        </p>
        <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">
{`{
  "error": {
    "code": "insufficient_scope",
    "message": "This API key doesn't have permission to change items. It needs write:item.",
    "required_scopes": ["write:item"],
    "missing_scopes": ["write:item"]
  }
}`}
        </pre>
        <p className="mt-3 text-sm text-muted-foreground">
          Every response carries an <code>x-request-id</code> header for support.
        </p>
      </section>

      <section className="mt-6 min-w-0 rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-xl">Endpoints</h2>
        <ul className="mt-4 space-y-2">
          {endpoints.map((endpoint) => (
            <li key={`${endpoint.method} ${endpoint.path}`} className="flex min-w-0 flex-col gap-1 border-b border-border pb-2 last:border-0 sm:flex-row sm:items-baseline sm:gap-3">
              <span className="w-16 shrink-0 rounded bg-accent px-2 py-0.5 text-center text-xs font-semibold text-accent-foreground">
                {endpoint.method}
              </span>
              <code className="min-w-0 text-sm break-all text-foreground">{endpoint.path}</code>
              <span className="min-w-0 text-sm break-words text-muted-foreground">{endpoint.note}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="mt-8 text-sm text-muted-foreground">
        Looking for the app? <Link className="underline" href="/">Go home</Link>.
      </p>
    </main>
  );
}
