"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ROOM_CHANGE_STATUS_OPTIONS,
} from "@/lib/rooms";

export interface RoomChangeRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  projectId: string | null;
  projectName: string | null;
}

export interface RoomChangeProjectOption {
  id: string;
  name: string;
}

interface RoomChangeBoardProps {
  roomId: string;
  propertySlug: string;
  initialChanges: RoomChangeRow[];
  projectOptions: RoomChangeProjectOption[];
  canWrite: boolean;
}

const NONE_VALUE = "__none__";

async function errorFrom(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * A room's idea board: changes live in four lanes from dreaming through done,
 * so ideas can be captured early and recorded once they actually happen.
 */
export function RoomChangeBoard({
  roomId,
  propertySlug,
  initialChanges,
  projectOptions,
  canWrite,
}: RoomChangeBoardProps) {
  const router = useRouter();
  const [changes, setChanges] = useState<RoomChangeRow[]>(initialChanges);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("dreaming");
  const [projectId, setProjectId] = useState(NONE_VALUE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const statusItems = useMemo(
    () => ROOM_CHANGE_STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    [],
  );
  const projectItems = useMemo(
    () => [
      { value: NONE_VALUE, label: "No project yet" },
      ...projectOptions.map((project) => ({ value: project.id, label: project.name })),
    ],
    [projectOptions],
  );

  async function addChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !title.trim()) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/rooms/${roomId}/changes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          status,
          projectId: projectId === NONE_VALUE ? null : projectId,
        }),
      });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't save that idea. Try again."));
        return;
      }
      const body = (await response.json()) as { change?: RoomChangeRow };
      if (body.change) {
        const projectName =
          body.change.projectId
            ? (projectOptions.find((project) => project.id === body.change?.projectId)?.name ?? null)
            : null;
        setChanges((current) => [{ ...body.change!, projectName }, ...current]);
      }
      setTitle("");
      setDescription("");
      setProjectId(NONE_VALUE);
      setStatus("dreaming");
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function changeStatus(change: RoomChangeRow, nextStatus: string) {
    setError("");
    try {
      const response = await fetch(`/api/v1/rooms/${roomId}/changes/${change.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't move that change. Try again."));
        return;
      }
      setChanges((current) =>
        current.map((item) => (item.id === change.id ? { ...item, status: nextStatus } : item)),
      );
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
  }

  async function removeChange(change: RoomChangeRow) {
    const confirmed = window.confirm(`Remove "${change.title}"? This can't be undone.`);
    if (!confirmed) return;
    setError("");
    try {
      const response = await fetch(`/api/v1/rooms/${roomId}/changes/${change.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't remove that change. Try again."));
        return;
      }
      setChanges((current) => current.filter((item) => item.id !== change.id));
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
  }

  return (
    <section className="space-y-5" aria-label="Ideas and changes">
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold text-foreground">Ideas &amp; changes</h2>
        <p className="text-sm text-muted-foreground">
          Dream out loud here, then record what actually happens in this room.
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {canWrite ? (
        <form
          onSubmit={addChange}
          className="space-y-3 rounded-[1rem] border border-dashed border-border bg-secondary/30 p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="room-change-title">Something you&apos;re imagining</Label>
              <Input
                id="room-change-title"
                value={title}
                maxLength={160}
                placeholder="Built-in window seat"
                className="mt-1.5 h-9"
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="room-change-description">Details</Label>
              <Textarea
                id="room-change-description"
                value={description}
                rows={2}
                maxLength={4000}
                placeholder="Cedar trim, storage underneath, linen cushion..."
                className="mt-1.5"
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="room-change-status">Stage</Label>
              <Select
                items={statusItems}
                value={status}
                onValueChange={(value) => {
                  if (typeof value === "string") setStatus(value);
                }}
              >
                <SelectTrigger id="room-change-status" className="mt-1.5 h-9 w-full">
                  <SelectValue />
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
              <Label htmlFor="room-change-project">Project</Label>
              <Select
                items={projectItems}
                value={projectId}
                onValueChange={(value) => {
                  if (typeof value === "string") setProjectId(value);
                }}
              >
                <SelectTrigger id="room-change-project" className="mt-1.5 h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projectItems.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={pending || !title.trim()}>
              {pending ? "Saving..." : "Add to the board"}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {ROOM_CHANGE_STATUS_OPTIONS.map((lane) => {
          const laneChanges = changes.filter((change) => change.status === lane.value);
          return (
            <div key={lane.value} className="flex flex-col gap-2.5 rounded-[1rem] bg-card p-3 ring-1 ring-foreground/10">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="text-sm font-medium text-foreground">{lane.label}</h3>
                <span className="text-xs tabular-nums text-muted-foreground">{laneChanges.length}</span>
              </div>
              {laneChanges.length === 0 ? (
                <p className="rounded-[0.625rem] bg-muted/40 px-3 py-3 text-xs text-muted-foreground">
                  {lane.value === "dreaming"
                    ? "Pinned ideas land here first."
                    : "Nothing here yet."}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {laneChanges.map((change) => (
                    <li
                      key={change.id}
                      className="space-y-2 rounded-[0.75rem] border border-border/70 bg-background/60 p-3"
                    >
                      <p className="text-sm font-medium text-foreground">{change.title}</p>
                      {change.description ? (
                        <p className="text-xs leading-5 text-muted-foreground">{change.description}</p>
                      ) : null}
                      {change.projectId ? (
                        <Link
                          href={`/p/${propertySlug}/projects/${change.projectId}`}
                          className="inline-flex items-center gap-1 text-xs text-primary underline underline-offset-4 hover:text-primary/80"
                        >
                          {change.projectName ?? "Linked project"}
                          <ArrowRight className="size-3" aria-hidden />
                        </Link>
                      ) : null}
                      {canWrite ? (
                        <div className="flex items-center gap-2 border-t border-border/60 pt-2">
                          <Select
                            items={statusItems}
                            value={change.status}
                            onValueChange={(value) => {
                              if (typeof value === "string") void changeStatus(change, value);
                            }}
                          >
                            <SelectTrigger size="sm" className="h-7 flex-1 text-xs" aria-label={`Stage for ${change.title}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {statusItems.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${change.title}`}
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => void removeChange(change)}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
