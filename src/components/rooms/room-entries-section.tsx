"use client";

import { useState } from "react";
import { Lightbulb, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { formatUtcDate } from "@/lib/date-format";
import {
  archiveDesignEntry,
  createDesignEntry,
  describeRoomsError,
  RoomsApiError,
  updateDesignEntry,
} from "@/lib/rooms-ui/api";
import {
  roomStatusBadgeVariant,
  roomStatusLabel,
  ROOM_STATUS_OPTIONS,
} from "@/lib/rooms-ui/format";
import type { DesignEntry, RoomChangeStatus } from "@/lib/rooms-ui/types";
import {
  designEntryFormSchema,
  emptyToNull,
  parseIssues,
  type IssueMap,
} from "@/lib/rooms-ui/validation";
import {
  ConfirmDialog,
  FieldError,
  FormAlert,
  RoomFormDialog,
  RoomSectionCard,
  SectionEmpty,
} from "./ui";

interface DesignEntryFormProps {
  roomId: string;
  entry?: DesignEntry;
  onSaved: () => void;
  onCancel: () => void;
}

function DesignEntryForm({ roomId, entry, onSaved, onCancel }: DesignEntryFormProps) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [status, setStatus] = useState<RoomChangeStatus>(entry?.status ?? "dreaming");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIssues({});
    const parsed = parseIssues(designEntryFormSchema, {
      title,
      description: emptyToNull(description),
      status,
      projectId: entry?.projectId ?? null,
    });
    if (!parsed.data) {
      setIssues(parsed.issues);
      setError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (entry) {
        await updateDesignEntry(entry.id, parsed.data);
      } else {
        await createDesignEntry(roomId, parsed.data);
      }
      onSaved();
    } catch (caught) {
      setError(describeRoomsError(caught));
      if (caught instanceof RoomsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <FormAlert message={error} />
      <div>
        <Label htmlFor="entry-title">Title</Label>
        <Input
          id="entry-title"
          value={title}
          maxLength={160}
          placeholder="Repaint the built-in shelves"
          className="mt-1.5 h-9"
          aria-invalid={Boolean(issues.title?.[0])}
          onChange={(event) => {
            setTitle(event.target.value);
            setIssues((current) => ({ ...current, title: [] }));
          }}
          required
        />
        <FieldError message={issues.title?.[0]} />
      </div>
      <div>
        <Label htmlFor="entry-status">Status</Label>
        <Select
          items={[...ROOM_STATUS_OPTIONS]}
          value={status}
          onValueChange={(value) => {
            if (typeof value === "string") setStatus(value as RoomChangeStatus);
          }}
        >
          <SelectTrigger id="entry-status" className="mt-1.5 h-9 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROOM_STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError message={issues.status?.[0]} />
      </div>
      <div>
        <Label htmlFor="entry-description">Details</Label>
        <Textarea
          id="entry-description"
          value={description}
          rows={4}
          maxLength={5000}
          placeholder="What you're imagining, what's holding it back, and what would make it real."
          className="mt-1.5"
          aria-invalid={Boolean(issues.description?.[0])}
          onChange={(event) => setDescription(event.target.value)}
        />
        <FieldError message={issues.description?.[0]} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
        <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : entry ? "Save changes" : "Add idea"}
        </Button>
      </div>
    </form>
  );
}

export function RoomEntriesSection({
  roomId,
  entries,
  canWrite,
  onChanged,
}: {
  roomId: string;
  entries: DesignEntry[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DesignEntry | undefined>(undefined);
  const [removeTarget, setRemoveTarget] = useState<DesignEntry | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [removeError, setRemoveError] = useState("");

  function openCreate() {
    setEditing(undefined);
    setDialogOpen(true);
  }

  function openEdit(entry: DesignEntry) {
    setEditing(entry);
    setDialogOpen(true);
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    setRemovePending(true);
    setRemoveError("");
    try {
      await archiveDesignEntry(removeTarget.id);
      setRemoveTarget(null);
      onChanged();
    } catch (caught) {
      setRemoveError(describeRoomsError(caught));
    } finally {
      setRemovePending(false);
    }
  }

  return (
    <RoomSectionCard
      id="ideas"
      title="Ideas & changes"
      description="Dreams forming and changes recorded for this room, from first thought to finished work."
      action={
        canWrite ? (
          <Button type="button" variant="outline" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-3.5" aria-hidden />
            Add idea
          </Button>
        ) : null
      }
    >
      {entries.length === 0 ? (
        <SectionEmpty
          icon={<Lightbulb className="size-5" strokeWidth={1.5} aria-hidden />}
          title="Nothing recorded yet"
          description="Jot down a change you're dreaming about for this room. You can move it along as it becomes planned or done."
          action={
            canWrite ? (
              <Button type="button" variant="outline" className="h-8 gap-1.5 px-3" onClick={openCreate}>
                <Plus className="size-3.5" aria-hidden />
                Add idea
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-base font-semibold text-foreground">
                      {entry.title}
                    </h3>
                    <Badge variant={roomStatusBadgeVariant(entry.status)}>
                      {roomStatusLabel(entry.status)}
                    </Badge>
                  </div>
                  {entry.description ? (
                    <p className="mt-1.5 text-sm leading-6 whitespace-pre-line text-muted-foreground">
                      {entry.description}
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-foreground/80">
                    Updated {formatUtcDate(entry.updatedAt)}
                  </p>
                </div>
                {canWrite ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${entry.title}`}
                      onClick={() => openEdit(entry)}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${entry.title}`}
                      onClick={() => setRemoveTarget(entry)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <RoomFormDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title={editing ? "Edit this idea" : "Add an idea"}
          description="Record what you're dreaming for this room and how close it is to happening."
        >
          {dialogOpen ? (
            <DesignEntryForm
              roomId={roomId}
              entry={editing}
              onCancel={() => setDialogOpen(false)}
              onSaved={() => {
                setDialogOpen(false);
                onChanged();
              }}
            />
          ) : null}
        </RoomFormDialog>
      ) : null}

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveTarget(null);
            setRemoveError("");
          }
        }}
        title="Remove this idea?"
        description={
          removeTarget
            ? `"${removeTarget.title}" will be archived for this room.`
            : ""
        }
        confirmLabel="Remove idea"
        pending={removePending}
        error={removeError}
        onConfirm={confirmRemove}
      />
    </RoomSectionCard>
  );
}
