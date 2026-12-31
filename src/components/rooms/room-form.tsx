"use client";

import { useMemo, useState, type FormEvent } from "react";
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
import { ROOM_TYPE_OPTIONS, isHexColor } from "@/lib/rooms";

export interface RoomFormExisting {
  id: string;
  name: string;
  roomType: string;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
}

interface RoomFormProps {
  mode: "create" | "edit";
  propertyId: string;
  propertySlug: string;
  room?: RoomFormExisting;
  onSaved?: () => void;
  onCancel?: () => void;
}

interface FormState {
  name: string;
  roomType: string;
  notes: string;
  paintColor: string;
  paintColorHex: string;
  paintBrand: string;
  paintFinish: string;
  paintCode: string;
}

function initialState(room: RoomFormExisting | undefined): FormState {
  return {
    name: room?.name ?? "",
    roomType: room?.roomType ?? "other",
    notes: room?.notes ?? "",
    paintColor: room?.paintColor ?? "",
    paintColorHex: room?.paintColorHex ?? "",
    paintBrand: room?.paintBrand ?? "",
    paintFinish: room?.paintFinish ?? "",
    paintCode: room?.paintCode ?? "",
  };
}

interface ApiErrorBody {
  error?: { message?: string; issues?: Record<string, string[]> };
}

function formatApiError(body: ApiErrorBody): string {
  const message = body.error?.message ?? "That didn't save. Try again.";
  const issue = body.error?.issues
    ? Object.values(body.error.issues).flat().find(Boolean)
    : undefined;
  return issue && issue !== message ? `${message} ${issue}` : message;
}

export function RoomForm({
  mode,
  propertyId,
  propertySlug,
  room,
  onSaved,
  onCancel,
}: RoomFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialState(room));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const roomTypeItems = useMemo(
    () => ROOM_TYPE_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    [],
  );

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const payload = {
        name: form.name.trim(),
        roomType: form.roomType,
        notes: form.notes.trim() || null,
        paintColor: form.paintColor.trim() || null,
        paintColorHex: form.paintColorHex.trim() || null,
        paintBrand: form.paintBrand.trim() || null,
        paintFinish: form.paintFinish.trim() || null,
        paintCode: form.paintCode.trim() || null,
      };
      const response = await fetch(
        mode === "create"
          ? `/api/v1/properties/${propertyId}/rooms`
          : `/api/v1/rooms/${room?.id}`,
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
      const body = (await response.json()) as { room?: { id: string } };
      if (mode === "create" && body.room) {
        router.push(`/p/${propertySlug}/rooms/${body.room.id}`);
        router.refresh();
        return;
      }
      onSaved?.();
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  const swatch = isHexColor(form.paintColorHex.trim()) ? form.paintColorHex.trim() : null;

  return (
    <form className="space-y-6" onSubmit={submit}>
      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="room-name">Room name</Label>
          <Input
            id="room-name"
            value={form.name}
            maxLength={120}
            placeholder="Guest room"
            className="mt-1.5 h-9"
            required
            onChange={(event) => update("name", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="room-type">Room type</Label>
          <Select
            items={roomTypeItems}
            value={form.roomType}
            onValueChange={(value) => {
              if (typeof value === "string") update("roomType", value);
            }}
          >
            <SelectTrigger id="room-type" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roomTypeItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="room-notes">What you&apos;re dreaming about</Label>
          <Textarea
            id="room-notes"
            value={form.notes}
            rows={3}
            maxLength={4000}
            placeholder="A quiet reading corner, warm lighting, a window seat..."
            className="mt-1.5"
            onChange={(event) => update("notes", event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-4 rounded-[1rem] border border-border bg-secondary/30 p-4">
        <div>
          <h3 className="font-heading text-base font-semibold text-foreground">Paint &amp; finish</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Record what is on the walls now, or the colour you want to try next.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="room-paint-color">Paint colour name</Label>
            <Input
              id="room-paint-color"
              value={form.paintColor}
              maxLength={120}
              placeholder="Sage Smoke"
              className="mt-1.5 h-9"
              onChange={(event) => update("paintColor", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="room-paint-hex">Colour swatch</Label>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                aria-hidden
                className="size-9 shrink-0 rounded-[0.5rem] border border-border bg-muted"
                style={swatch ? { backgroundColor: swatch } : undefined}
              />
              <Input
                id="room-paint-hex"
                value={form.paintColorHex}
                maxLength={7}
                placeholder="#A7B39A"
                className="h-9"
                onChange={(event) => update("paintColorHex", event.target.value)}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="room-paint-brand">Paint brand</Label>
            <Input
              id="room-paint-brand"
              value={form.paintBrand}
              maxLength={120}
              placeholder="Benjamin Moore"
              className="mt-1.5 h-9"
              onChange={(event) => update("paintBrand", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="room-paint-code">Paint code</Label>
            <Input
              id="room-paint-code"
              value={form.paintCode}
              maxLength={80}
              placeholder="OC-14"
              className="mt-1.5 h-9"
              onChange={(event) => update("paintCode", event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="room-paint-finish">Finish</Label>
            <Input
              id="room-paint-finish"
              value={form.paintFinish}
              maxLength={80}
              placeholder="Eggshell"
              className="mt-1.5 h-9"
              onChange={(event) => update("paintFinish", event.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-4" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : mode === "create" ? "Add room" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
