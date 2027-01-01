"use client";

import { useState } from "react";
import Link from "next/link";
import { FileUp, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ApiErrorBody {
  error?: {
    message?: string;
    issues?: Record<string, string[] | undefined>;
  };
}

interface ImportedProperty {
  id: string;
  name: string;
  slug: string;
}

function errorMessage(body: ApiErrorBody, fallback: string): string {
  const issues = body.error?.issues;
  if (issues) {
    for (const messages of Object.values(issues)) {
      if (messages && messages.length > 0) return messages[0];
    }
  }
  return body.error?.message ?? fallback;
}

export function BookletImport({ canImport }: { canImport: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<ImportedProperty | null>(null);

  async function handleImport() {
    if (!canImport) return;
    setError("");
    setImported(null);
    if (!file) {
      setError("Choose a booklet JSON file first.");
      return;
    }

    setPending(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setError("That file isn't valid JSON. Choose an exported booklet .json file.");
        return;
      }

      const response = await fetch("/api/v1/booklets/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const body = (await response.json().catch(() => ({}))) as
        | { property: ImportedProperty; counts: Record<string, number | boolean> }
        | ApiErrorBody;

      if (!response.ok) {
        setError(errorMessage(body as ApiErrorBody, "That booklet couldn't be imported."));
        return;
      }

      const created = (body as { property: ImportedProperty }).property;
      setImported(created);
      setFile(null);
    } catch {
      setError("We couldn't import that booklet. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="booklet-import-heading"
      className="mt-8 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <FileUp className="size-4" strokeWidth={1.5} aria-hidden />
        </span>
        <div>
          <h2
            id="booklet-import-heading"
            className="font-heading text-lg font-semibold text-foreground"
          >
            Import a booklet
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            Have a Hearth share booklet JSON file? Import it as a brand-new house with its
            selected rooms, room-design details, metrics, and owner notes. Existing houses
            aren&apos;t changed.
          </p>
        </div>
      </div>

      {!canImport ? (
        <p className="mt-4 rounded-[0.75rem] bg-muted/40 p-3 text-sm text-muted-foreground">
          Only app admins can import a booklet as a new property.
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          <div className="max-w-md">
            <Label htmlFor="booklet-import-file">Choose a booklet JSON file</Label>
            <Input
              id="booklet-import-file"
              type="file"
              accept=".json,application/json"
              className="mt-1.5 h-9"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
                setImported(null);
              }}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Booklets are validated before anything is created, and private fields are rejected.
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {imported ? (
            <div
              role="status"
              className="flex flex-wrap items-center gap-3 rounded-[0.625rem] bg-accent px-3 py-2 text-sm text-accent-foreground"
            >
              <span>Imported &ldquo;{imported.name}&rdquo; as a new house.</span>
              <Link
                href={`/p/${imported.slug}`}
                className={buttonVariants({ variant: "outline", size: "sm", className: "h-7 px-2.5" })}
              >
                Open the new house
              </Link>
            </div>
          ) : null}

          <Button
            type="button"
            className="h-9 gap-1.5 px-4"
            disabled={pending || !file}
            onClick={() => void handleImport()}
          >
            <Upload className="size-4" aria-hidden />
            Import as new house
          </Button>
        </div>
      )}
    </section>
  );
}
