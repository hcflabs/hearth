"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  projectPriorityLabel,
  projectStatusLabel,
} from "@/lib/projects";

export interface ProjectFormExisting {
  id: string;
  name: string;
  description: string | null;
  status: string;
  priority: string;
  budgetCents: number | null;
  startDate: string | null;
  targetDate: string | null;
  tags: string[];
}

interface ProjectFormProps {
  mode: "create" | "edit";
  propertyId: string;
  propertySlug: string;
  currency: string;
  project?: ProjectFormExisting;
  onSaved?: (project: { id: string }) => void;
  onCancel?: () => void;
}

interface FormState {
  name: string;
  description: string;
  status: string;
  priority: string;
  budget: string;
  startDate: string;
  targetDate: string;
  tags: string;
}

interface ApiErrorBody {
  error?: {
    message?: string;
    details?: Record<string, string[] | undefined>;
  };
}

function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return String(cents / 100);
}

function inputToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric * 100);
}

function parseTags(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(",")) {
    const tag = raw.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
}

function initialState(project: ProjectFormExisting | undefined): FormState {
  return {
    name: project?.name ?? "",
    description: project?.description ?? "",
    status: project?.status ?? "planned",
    priority: project?.priority ?? "medium",
    budget: centsToInput(project?.budgetCents),
    startDate: project?.startDate ?? "",
    targetDate: project?.targetDate ?? "",
    tags: project?.tags?.join(", ") ?? "",
  };
}

function formatApiError(body: ApiErrorBody): string {
  const details = body.error?.details;
  if (details) {
    for (const messages of Object.values(details)) {
      if (messages && messages.length > 0) return messages[0];
    }
  }
  return body.error?.message ?? "That didn't save. Try again.";
}

export function ProjectForm({
  mode,
  propertyId,
  propertySlug,
  currency,
  project,
  onSaved,
  onCancel,
}: ProjectFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialState(project));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const statusItems = PROJECT_STATUS_OPTIONS.map((option) => ({ ...option }));
  const priorityItems = PROJECT_PRIORITY_OPTIONS.map((option) => ({ ...option }));

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const name = form.name.trim();
    if (!name) {
      setError("Give this project a name.");
      return;
    }
    if (form.budget.trim() !== "") {
      const numeric = Number(form.budget);
      if (!Number.isFinite(numeric) || numeric < 0) {
        setError("Enter a budget of zero or more, or leave it blank for now.");
        return;
      }
    }
    if (form.startDate && form.targetDate && form.targetDate < form.startDate) {
      setError("Pick a target date on or after the start date.");
      return;
    }

    setPending(true);
    try {
      const payload = {
        name,
        description: form.description.trim() ? form.description.trim() : null,
        status: form.status,
        priority: form.priority,
        budgetCents: inputToCents(form.budget),
        startDate: form.startDate || null,
        targetDate: form.targetDate || null,
        tags: parseTags(form.tags),
      };
      const response = await fetch(
        mode === "create"
          ? `/api/v1/properties/${propertyId}/projects`
          : `/api/v1/projects/${project?.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(formatApiError(body));
        return;
      }
      const body = (await response.json()) as { project?: { id: string } };
      if (mode === "create" && body.project) {
        router.push(`/p/${propertySlug}/projects/${body.project.id}`);
        router.refresh();
        return;
      }
      if (body.project) onSaved?.(body.project);
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-6" onSubmit={submit}>
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="mb-4">
          <h2 className="font-heading text-lg font-semibold text-foreground">The basics</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            What are you working on, and where does it stand?
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="project-name">Project name</Label>
            <Input
              id="project-name"
              value={form.name}
              maxLength={200}
              placeholder="Fix the back fence"
              className="mt-1.5 h-9"
              onChange={(event) => update("name", event.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="project-description">Description</Label>
            <Textarea
              id="project-description"
              value={form.description}
              rows={3}
              placeholder="Optional — what needs doing, and why it matters."
              className="mt-1.5"
              onChange={(event) => update("description", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="project-status">Status</Label>
            <Select
              items={statusItems}
              value={form.status}
              onValueChange={(value) => {
                if (typeof value === "string") update("status", value);
              }}
            >
              <SelectTrigger id="project-status" className="mt-1.5 h-9 w-full">
                <SelectValue>{projectStatusLabel(form.status)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {statusItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="project-priority">Priority</Label>
            <Select
              items={priorityItems}
              value={form.priority}
              onValueChange={(value) => {
                if (typeof value === "string") update("priority", value);
              }}
            >
              <SelectTrigger id="project-priority" className="mt-1.5 h-9 w-full">
                <SelectValue>{projectPriorityLabel(form.priority)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {priorityItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="mb-4">
          <h2 className="font-heading text-lg font-semibold text-foreground">
            Budget and timing
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Optional guardrails. Leave any of these blank if they&apos;re not settled yet.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="project-budget">Budget ({currency})</Label>
            <Input
              id="project-budget"
              inputMode="decimal"
              value={form.budget}
              placeholder="0.00"
              className="mt-1.5 h-9"
              onChange={(event) => update("budget", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="project-tags">Tags</Label>
            <Input
              id="project-tags"
              value={form.tags}
              placeholder="yard, winter"
              className="mt-1.5 h-9"
              onChange={(event) => update("tags", event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">Separate tags with commas.</p>
          </div>
          <div>
            <Label htmlFor="project-start">Start date</Label>
            <Input
              id="project-start"
              type="date"
              value={form.startDate}
              className="mt-1.5 h-9"
              onChange={(event) => update("startDate", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="project-target">Target date</Label>
            <Input
              id="project-target"
              type="date"
              value={form.targetDate}
              className="mt-1.5 h-9"
              onChange={(event) => update("targetDate", event.target.value)}
            />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : mode === "create" ? "Create project" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
