"use client";

import { useState } from "react";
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
  createRoom,
  describeRoomsError,
  RoomsApiError,
  updateRoom,
} from "@/lib/rooms-ui/api";
import { ROOM_TYPE_OPTIONS } from "@/lib/rooms-ui/format";
import type { RoomSummary, RoomType } from "@/lib/rooms-ui/types";
import {
  emptyToNull,
  normalizeRoomHex,
  parseIssues,
  roomFormSchema,
  type IssueMap,
} from "@/lib/rooms-ui/validation";
import { FieldError, FormAlert } from "./ui";

interface RoomFormProps {
  mode: "create" | "edit";
  propertyId: string;
  room?: RoomSummary;
  onSaved?: (room: RoomSummary) => void;
  onCancel?: () => void;
}

interface RoomFormState {
  name: string;
  roomType: RoomType;
  paintColor: string;
  paintColorHex: string;
  paintBrand: string;
  paintFinish: string;
  paintCode: string;
  notes: string;
}

function initialState(room: RoomSummary | undefined): RoomFormState {
  return {
    name: room?.name ?? "",
    roomType: room?.roomType ?? "other",
    paintColor: room?.paintColor ?? "",
    paintColorHex: room?.paintColorHex ?? "",
    paintBrand: room?.paintBrand ?? "",
    paintFinish: room?.paintFinish ?? "",
    paintCode: room?.paintCode ?? "",
    notes: room?.notes ?? "",
  };
}

export function RoomForm({ mode, propertyId, room, onSaved, onCancel }: RoomFormProps) {
  const [form, setForm] = useState<RoomFormState>(() => initialState(room));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});
  const isEditing = mode === "edit";

  const hexPreview = /^#[0-9a-fA-F]{6}$/.test(form.paintColorHex.trim())
    ? form.paintColorHex.trim()
    : null;

  function update<K extends keyof RoomFormState>(key: K, value: RoomFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setIssues((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIssues({});
    const parsed = parseIssues(roomFormSchema, {
      name: form.name,
      roomType: form.roomType,
      notes: emptyToNull(form.notes),
      paintColor: emptyToNull(form.paintColor),
      paintColorHex: normalizeRoomHex(form.paintColorHex),
      paintBrand: emptyToNull(form.paintBrand),
      paintFinish: emptyToNull(form.paintFinish),
      paintCode: emptyToNull(form.paintCode),
    });
    if (!parsed.data) {
      setIssues(parsed.issues);
      setError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      const saved =
        isEditing && room
          ? await updateRoom(room.id, parsed.data)
          : await createRoom(propertyId, parsed.data);
      onSaved?.(saved);
    } catch (caught) {
      setError(describeRoomsError(caught));
      if (caught instanceof RoomsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <FormAlert message={error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="room-name">Room name</Label>
          <Input
            id="room-name"
            value={form.name}
            maxLength={120}
            placeholder="Primary bedroom"
            className="mt-1.5 h-9"
            aria-invalid={Boolean(issues.name?.[0])}
            onChange={(event) => update("name", event.target.value)}
            required
          />
          <FieldError message={issues.name?.[0]} />
        </div>
        <div>
          <Label htmlFor="room-type">Room type</Label>
          <Select
            items={[...ROOM_TYPE_OPTIONS]}
            value={form.roomType}
            onValueChange={(value) => {
              if (typeof value === "string") update("roomType", value as RoomType);
            }}
          >
            <SelectTrigger id="room-type" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROOM_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError message={issues.roomType?.[0]} />
        </div>
      </div>

      <section className="space-y-4 rounded-[0.9rem] bg-muted/20 p-4 ring-1 ring-foreground/10">
        <div>
          <h3 className="font-heading text-base font-semibold text-foreground">Paint &amp; finishes</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Record what&apos;s on the walls now, or the colour you&apos;re dreaming about.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="room-paint-color">Paint colour</Label>
            <Input
              id="room-paint-color"
              value={form.paintColor}
              maxLength={120}
              placeholder="Sage olive"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.paintColor?.[0])}
              onChange={(event) => update("paintColor", event.target.value)}
            />
            <FieldError message={issues.paintColor?.[0]} />
          </div>
          <div>
            <Label htmlFor="room-paint-hex">Colour hex</Label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick paint colour"
                value={hexPreview ?? "#d8c9b8"}
                onChange={(event) => update("paintColorHex", event.target.value.toUpperCase())}
                className="size-9 shrink-0 cursor-pointer rounded-[0.625rem] border border-input bg-transparent p-1"
              />
              <Input
                id="room-paint-hex"
                value={form.paintColorHex}
                maxLength={7}
                placeholder="#A7B39A"
                className="h-9 font-mono"
                aria-invalid={Boolean(issues.paintColorHex?.[0])}
                onChange={(event) => update("paintColorHex", event.target.value)}
              />
            </div>
            <FieldError message={issues.paintColorHex?.[0]} />
          </div>
          <div>
            <Label htmlFor="room-paint-brand">Paint brand</Label>
            <Input
              id="room-paint-brand"
              value={form.paintBrand}
              maxLength={120}
              placeholder="Benjamin Moore"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.paintBrand?.[0])}
              onChange={(event) => update("paintBrand", event.target.value)}
            />
            <FieldError message={issues.paintBrand?.[0]} />
          </div>
          <div>
            <Label htmlFor="room-paint-finish">Finish</Label>
            <Input
              id="room-paint-finish"
              value={form.paintFinish}
              maxLength={120}
              placeholder="Eggshell"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.paintFinish?.[0])}
              onChange={(event) => update("paintFinish", event.target.value)}
            />
            <FieldError message={issues.paintFinish?.[0]} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="room-paint-code">Paint code</Label>
            <Input
              id="room-paint-code"
              value={form.paintCode}
              maxLength={64}
              placeholder="Optional — e.g. 2147-50"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.paintCode?.[0])}
              onChange={(event) => update("paintCode", event.target.value)}
            />
            <FieldError message={issues.paintCode?.[0]} />
          </div>
        </div>
      </section>

      <div>
        <Label htmlFor="room-notes">Notes</Label>
        <Textarea
          id="room-notes"
          value={form.notes}
          rows={4}
          maxLength={5000}
          placeholder="What you love about the space, what you'd change, and what comes next."
          className="mt-1.5"
          aria-invalid={Boolean(issues.notes?.[0])}
          onChange={(event) => update("notes", event.target.value)}
        />
        <FieldError message={issues.notes?.[0]} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : isEditing ? "Save changes" : "Add room"}
        </Button>
      </div>
    </form>
  );
}
