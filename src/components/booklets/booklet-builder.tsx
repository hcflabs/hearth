"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Download, Eye, FileText, Plus, Save, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  BOOKLET_DESIGN_FIELD_OPTIONS,
  bookletChangeCountLabel,
  bookletDesignFieldLabel,
  bookletRoomTypeLabel,
} from "@/lib/booklets";
import { formatUtcDateTime } from "@/lib/date-format";
import { metricAggregationLabel, metricKindLabel } from "@/lib/metrics";
import type { ShareBooklet, ShareBookletDesignField } from "@/server/validation/share-booklet";

export interface BookletPropertyOption {
  id: string;
  name: string;
}

interface DraftDto {
  id: string;
  propertyId: string;
  title: string;
  locale: string;
  roomIds: string[];
  roomDesignFields: ShareBookletDesignField[];
  metricIds: string[];
  includeOwnerNotes: boolean;
  ownerNotes: {
    intro?: string;
    entries?: { title: string; body: string }[];
  } | null;
  createdAt: string;
  updatedAt: string;
}

interface SourceRoomDto {
  id: string;
  name: string;
  roomType: string;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  changes: { title: string; description: string | null; status: string }[];
}

interface SourceMetricDto {
  id: string;
  name: string;
  description: string | null;
  kind: "measurement" | "currency" | "count" | "ratio";
  unit: string;
  category: string | null;
  aggregation: "sum" | "avg" | "last" | "max" | "min";
  targetValue: number | null;
}

interface SourceDto {
  property: { name: string };
  rooms: SourceRoomDto[];
  metrics: SourceMetricDto[];
}

type PreviewDto =
  | { ok: true; booklet: ShareBooklet }
  | { ok: false; issues: Record<string, string[]> };

interface ApiErrorBody {
  error?: {
    message?: string;
    details?: Record<string, string[] | undefined>;
  };
}

interface OwnerNoteEntryDraft {
  title: string;
  body: string;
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

function roomHasField(room: SourceRoomDto, field: ShareBookletDesignField): boolean {
  switch (field) {
    case "notes":
      return Boolean(room.notes);
    case "paintColor":
      return Boolean(room.paintColor);
    case "paintColorHex":
      return Boolean(room.paintColorHex);
    case "paintBrand":
      return Boolean(room.paintBrand);
    case "paintFinish":
      return Boolean(room.paintFinish);
    case "paintCode":
      return Boolean(room.paintCode);
    case "changes":
      return room.changes.length > 0;
  }
}

function toggleValue(values: string[], value: string, checked: boolean): string[] {
  if (checked) return values.includes(value) ? values : [...values, value];
  return values.filter((item) => item !== value);
}

function PreviewIssues({ issues }: { issues: Record<string, string[]> }) {
  const messages = Object.values(issues).flat();
  if (messages.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 text-sm text-destructive">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

function BookletPreview({ preview }: { preview: PreviewDto }) {
  if (!preview.ok) {
    return (
      <div>
        <p className="font-heading text-base font-semibold text-foreground">
          This booklet isn&apos;t ready yet
        </p>
        <PreviewIssues issues={preview.issues} />
      </div>
    );
  }

  const { booklet } = preview;
  const address = [
    booklet.manifest.sourceProperty.addressLine1,
    booklet.manifest.sourceProperty.addressLine2,
    booklet.manifest.sourceProperty.city,
    booklet.manifest.sourceProperty.region,
    booklet.manifest.sourceProperty.postalCode,
    booklet.manifest.sourceProperty.country,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <article aria-label="Booklet preview" className="space-y-5">
      <header className="border-b border-border pb-4">
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Preview</p>
        <h3 className="mt-1 font-heading text-2xl font-semibold text-foreground">
          {booklet.manifest.title}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {booklet.manifest.sourceProperty.name}
          {address ? ` · ${address}` : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge variant="secondary">
            {booklet.manifest.selection.roomCount} {booklet.manifest.selection.roomCount === 1 ? "room" : "rooms"}
          </Badge>
          <Badge variant="secondary">
            {booklet.manifest.selection.metricCount}{" "}
            {booklet.manifest.selection.metricCount === 1 ? "metric" : "metrics"}
          </Badge>
          {booklet.manifest.selection.includeOwnerNotes ? (
            <Badge variant="secondary">Owner notes included</Badge>
          ) : null}
        </div>
      </header>

      {booklet.rooms.length > 0 ? (
        <section>
          <h4 className="font-heading text-lg font-semibold text-foreground">Rooms</h4>
          <div className="mt-2 space-y-3">
            {booklet.rooms.map((room) => (
              <div key={room.ref} className="rounded-[0.75rem] bg-muted/40 p-3">
                <p className="font-medium text-foreground">
                  {room.name}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {bookletRoomTypeLabel(room.roomType)}
                  </span>
                </p>
                {room.design ? (
                  <dl className="mt-2 space-y-1 text-sm">
                    {room.design.notes ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("notes")}: </dt>
                        <dd className="inline text-foreground">{room.design.notes}</dd>
                      </div>
                    ) : null}
                    {room.design.paintColor ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("paintColor")}: </dt>
                        <dd className="inline text-foreground">{room.design.paintColor}</dd>
                      </div>
                    ) : null}
                    {room.design.paintColorHex ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("paintColorHex")}: </dt>
                        <dd className="inline font-mono text-foreground">{room.design.paintColorHex}</dd>
                      </div>
                    ) : null}
                    {room.design.paintBrand ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("paintBrand")}: </dt>
                        <dd className="inline text-foreground">{room.design.paintBrand}</dd>
                      </div>
                    ) : null}
                    {room.design.paintFinish ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("paintFinish")}: </dt>
                        <dd className="inline text-foreground">{room.design.paintFinish}</dd>
                      </div>
                    ) : null}
                    {room.design.paintCode ? (
                      <div>
                        <dt className="inline text-muted-foreground">{bookletDesignFieldLabel("paintCode")}: </dt>
                        <dd className="inline text-foreground">{room.design.paintCode}</dd>
                      </div>
                    ) : null}
                    {room.design.changes && room.design.changes.length > 0 ? (
                      <div>
                        <dt className="text-muted-foreground">{bookletDesignFieldLabel("changes")}:</dt>
                        <dd>
                          <ul className="mt-1 space-y-1">
                            {room.design.changes.map((change) => (
                              <li key={`${room.ref}-${change.title}`}>
                                <span className="font-medium text-foreground">{change.title}</span>{" "}
                                <span className="text-muted-foreground">({change.status})</span>
                                {change.description ? (
                                  <span className="block text-muted-foreground">{change.description}</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">No room-design details selected.</p>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {booklet.metrics.length > 0 ? (
        <section>
          <h4 className="font-heading text-lg font-semibold text-foreground">Metrics</h4>
          <div className="mt-2 space-y-3">
            {booklet.metrics.map((metric) => (
              <div key={metric.ref} className="rounded-[0.75rem] bg-muted/40 p-3">
                <p className="font-medium text-foreground">
                  {metric.name}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {metricKindLabel(metric.kind)} · {metric.unit} ·{" "}
                    {metricAggregationLabel(metric.aggregation)}
                  </span>
                </p>
                {metric.description ? (
                  <p className="mt-1 text-sm text-muted-foreground">{metric.description}</p>
                ) : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  {metric.readings.length} {metric.readings.length === 1 ? "reading" : "readings"}
                  {metric.targetValue !== null ? ` · target ${metric.targetValue} ${metric.unit}` : ""}
                </p>
                {metric.readings.length > 0 ? (
                  <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                    {metric.readings.slice(0, 5).map((reading) => (
                      <li key={`${metric.ref}-${reading.recordedOn}-${reading.value}`}>
                        {reading.recordedOn}: {reading.value} {metric.unit}
                        {reading.notes ? ` — ${reading.notes}` : ""}
                      </li>
                    ))}
                    {metric.readings.length > 5 ? (
                      <li>…and {metric.readings.length - 5} more</li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {booklet.ownerNotes ? (
        <section>
          <h4 className="font-heading text-lg font-semibold text-foreground">Owner notes</h4>
          {booklet.ownerNotes.intro ? (
            <p className="mt-2 text-sm leading-6 text-foreground">{booklet.ownerNotes.intro}</p>
          ) : null}
          {booklet.ownerNotes.entries && booklet.ownerNotes.entries.length > 0 ? (
            <div className="mt-2 space-y-2">
              {booklet.ownerNotes.entries.map((entry) => (
                <div key={entry.title} className="rounded-[0.75rem] bg-muted/40 p-3">
                  <p className="font-medium text-foreground">{entry.title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{entry.body}</p>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </article>
  );
}

export function BookletBuilder({ properties }: { properties: BookletPropertyOption[] }) {
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? "");
  const [source, setSource] = useState<SourceDto | null>(null);
  const [drafts, setDrafts] = useState<DraftDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [selectedDesignFields, setSelectedDesignFields] = useState<ShareBookletDesignField[]>([]);
  const [selectedMetricIds, setSelectedMetricIds] = useState<string[]>([]);
  const [includeOwnerNotes, setIncludeOwnerNotes] = useState(false);
  const [ownerIntro, setOwnerIntro] = useState("");
  const [ownerEntries, setOwnerEntries] = useState<OwnerNoteEntryDraft[]>([]);
  const [preview, setPreview] = useState<PreviewDto | null>(null);

  const propertyItems = useMemo(
    () => properties.map((property) => ({ value: property.id, label: property.name })),
    [properties],
  );

  useEffect(() => {
    if (!propertyId) return;
    let alive = true;

    void (async () => {
      setLoading(true);
      setError("");
      try {
        const [sourceResponse, draftsResponse] = await Promise.all([
          fetch(`/api/v1/properties/${propertyId}/booklets/source`),
          fetch(`/api/v1/properties/${propertyId}/booklets`),
        ]);
        if (!alive) return;
        if (!sourceResponse.ok) {
          setError("We couldn't load this property's shareable details.");
          setSource(null);
        } else {
          const body = (await sourceResponse.json()) as { source: SourceDto };
          setSource(body.source);
        }
        if (draftsResponse.ok) {
          const body = (await draftsResponse.json()) as { drafts: DraftDto[] };
          setDrafts(body.drafts);
        }
      } catch {
        if (alive) setError("We couldn't load this property's shareable details.");
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [propertyId]);

  function resetForm() {
    setEditingDraftId(null);
    setTitle("");
    setSelectedRoomIds([]);
    setSelectedDesignFields([]);
    setSelectedMetricIds([]);
    setIncludeOwnerNotes(false);
    setOwnerIntro("");
    setOwnerEntries([]);
    setPreview(null);
    setError("");
    setNotice("");
  }

  function chooseProperty(nextPropertyId: string) {
    if (nextPropertyId === propertyId) return;
    setPropertyId(nextPropertyId);
    setSource(null);
    setDrafts([]);
    resetForm();
  }

  function openDraft(draft: DraftDto) {
    setEditingDraftId(draft.id);
    setTitle(draft.title);
    setSelectedRoomIds(draft.roomIds);
    setSelectedDesignFields(draft.roomDesignFields);
    setSelectedMetricIds(draft.metricIds);
    setIncludeOwnerNotes(draft.includeOwnerNotes);
    setOwnerIntro(draft.ownerNotes?.intro ?? "");
    setOwnerEntries(draft.ownerNotes?.entries ?? []);
    setError("");
    setNotice("");
    void loadSavedPreview(draft.id);
  }

  async function loadSavedPreview(draftId: string) {
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/booklets/${draftId}/preview`);
      if (!response.ok) return;
      const body = (await response.json()) as { preview: PreviewDto };
      setPreview(body.preview);
    } catch {
      // Preview is optional here; the editor remains usable.
    }
  }

  function buildSelectionPayload() {
    const entries = ownerEntries
      .map((entry) => ({ title: entry.title.trim(), body: entry.body.trim() }))
      .filter((entry) => entry.title !== "" && entry.body !== "");
    const intro = ownerIntro.trim();
    return {
      title: title.trim(),
      roomIds: selectedRoomIds,
      roomDesignFields: selectedRoomIds.length > 0 ? selectedDesignFields : [],
      metricIds: selectedMetricIds,
      includeOwnerNotes,
      ownerNotes: {
        ...(intro ? { intro } : {}),
        ...(entries.length > 0 ? { entries } : {}),
      },
    };
  }

  async function runPreview() {
    if (!propertyId) return;
    setError("");
    setNotice("");
    if (!title.trim()) {
      setError("Give this booklet a title before previewing.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/booklets/preview`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildSelectionPayload()),
      });
      const body = (await response.json().catch(() => ({}))) as
        | { preview: PreviewDto }
        | ApiErrorBody;
      if (!response.ok) {
        setError(formatApiError(body as ApiErrorBody));
        return;
      }
      setPreview((body as { preview: PreviewDto }).preview);
    } catch {
      setError("We couldn't build that preview. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function saveDraft() {
    if (!propertyId) return;
    setError("");
    setNotice("");
    if (!title.trim()) {
      setError("Give this booklet a title before saving.");
      return;
    }
    setPending(true);
    try {
      const url = editingDraftId
        ? `/api/v1/properties/${propertyId}/booklets/${editingDraftId}`
        : `/api/v1/properties/${propertyId}/booklets`;
      const response = await fetch(url, {
        method: editingDraftId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildSelectionPayload()),
      });
      const body = (await response.json().catch(() => ({}))) as
        | { draft: DraftDto }
        | ApiErrorBody;
      if (!response.ok) {
        setError(formatApiError(body as ApiErrorBody));
        return;
      }
      const saved = (body as { draft: DraftDto }).draft;
      setEditingDraftId(saved.id);
      setDrafts((current) => {
        const rest = current.filter((draft) => draft.id !== saved.id);
        return [saved, ...rest];
      });
      setNotice("Draft saved. You can keep revising it or preview it again.");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (properties.length === 0) {
    return (
      <p className="mt-8 rounded-[1rem] bg-card p-6 text-sm text-muted-foreground ring-1 ring-foreground/10">
        Add or open a property first, then come back to make a share booklet.
      </p>
    );
  }

  const rooms = source?.rooms ?? [];
  const metrics = source?.metrics ?? [];

  return (
    <div className="mt-8 space-y-6">
      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-accent px-3 py-2 text-sm text-accent-foreground">
          {notice}
        </p>
      ) : null}

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="w-full max-w-md">
            <Label htmlFor="booklet-property">Choose the property</Label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              The booklet only draws from this property&apos;s shareable details.
            </p>
            <Select
              items={propertyItems}
              value={propertyId}
              onValueChange={(value) => {
                if (typeof value === "string") chooseProperty(value);
              }}
            >
              <SelectTrigger id="booklet-property" className="mt-1.5 h-9 w-full">
                <SelectValue>
                  {properties.find((property) => property.id === propertyId)?.name ?? "Choose a property"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {propertyItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" className="h-9 gap-1.5 px-3.5" onClick={resetForm}>
            <Plus className="size-4" aria-hidden />
            New booklet
          </Button>
        </div>

        <div className="mt-5 max-w-2xl">
          <Label htmlFor="booklet-title">Booklet title</Label>
          <Input
            id="booklet-title"
            value={title}
            maxLength={200}
            placeholder="Maple Street house handbook"
            className="mt-1.5 h-9"
            onChange={(event) => setTitle(event.target.value)}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Shown on the cover and in the JSON manifest.
          </p>
        </div>
      </section>

      {loading ? (
        <p className="rounded-[1rem] bg-card p-5 text-sm text-muted-foreground ring-1 ring-foreground/10">
          Loading this property&apos;s rooms and metrics...
        </p>
      ) : null}

      {!loading && source ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
            <div className="mb-3 flex items-center gap-2">
              <BookOpen className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
              <h2 className="font-heading text-lg font-semibold text-foreground">Rooms</h2>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              Tick only the rooms you want the next owners to see. You can leave rooms out.
            </p>
            {rooms.length === 0 ? (
              <p className="mt-4 rounded-[0.75rem] bg-muted/40 p-3 text-sm text-muted-foreground">
                No room-design entries are saved for this property yet. You can still share metrics or owner notes.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {rooms.map((room) => {
                  const checked = selectedRoomIds.includes(room.id);
                  return (
                    <div key={room.id} className="rounded-[0.75rem] bg-muted/30 p-3 ring-1 ring-foreground/5">
                      <label className="flex items-start gap-2.5 text-sm">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(value) =>
                            setSelectedRoomIds((current) =>
                              toggleValue(current, room.id, Boolean(value)),
                            )
                          }
                        />
                        <span>
                          <span className="font-medium text-foreground">{room.name}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {bookletRoomTypeLabel(room.roomType)}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {[
                              room.paintColor,
                              room.paintBrand,
                              room.paintFinish,
                              room.changes.length > 0 ? bookletChangeCountLabel(room.changes.length) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "No design details yet"}
                          </span>
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 border-t border-border pt-4">
              <h3 className="font-heading text-base font-semibold text-foreground">
                Room-design page details
              </h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Choose which details from the selected rooms travel with the booklet.
              </p>
              <div className="mt-3 space-y-2">
                {BOOKLET_DESIGN_FIELD_OPTIONS.map((option) => {
                  const available = rooms.some(
                    (room) => selectedRoomIds.includes(room.id) && roomHasField(room, option.value),
                  );
                  return (
                    <label
                      key={option.value}
                      className={`flex items-start gap-2.5 text-sm ${
                        selectedRoomIds.length === 0 ? "opacity-60" : ""
                      }`}
                    >
                      <Checkbox
                        checked={selectedDesignFields.includes(option.value)}
                        disabled={selectedRoomIds.length === 0}
                        onCheckedChange={(value) =>
                          setSelectedDesignFields((current) =>
                            toggleValue(current, option.value, Boolean(value)) as ShareBookletDesignField[],
                          )
                        }
                      />
                      <span>
                        <span className="font-medium text-foreground">{option.label}</span>
                        <span className="block text-xs text-muted-foreground">{option.hint}</span>
                        {selectedRoomIds.length > 0 && !available ? (
                          <span className="block text-xs text-muted-foreground">
                            No saved value in the selected rooms.
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          <div className="space-y-6">
            <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
              <h2 className="font-heading text-lg font-semibold text-foreground">Metrics</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Tick the metrics you want to hand over with their readings.
              </p>
              {metrics.length === 0 ? (
                <p className="mt-4 rounded-[0.75rem] bg-muted/40 p-3 text-sm text-muted-foreground">
                  No metrics saved for this property yet.
                </p>
              ) : (
                <div className="mt-4 space-y-2">
                  {metrics.map((metric) => (
                    <label
                      key={metric.id}
                      className="flex items-start gap-2.5 rounded-[0.75rem] bg-muted/30 p-3 text-sm ring-1 ring-foreground/5"
                    >
                      <Checkbox
                        checked={selectedMetricIds.includes(metric.id)}
                        onCheckedChange={(value) =>
                          setSelectedMetricIds((current) =>
                            toggleValue(current, metric.id, Boolean(value)),
                          )
                        }
                      />
                      <span>
                        <span className="font-medium text-foreground">{metric.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {metricKindLabel(metric.kind)} · {metric.unit} ·{" "}
                          {metricAggregationLabel(metric.aggregation)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
              <h2 className="font-heading text-lg font-semibold text-foreground">Owner notes</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Write your own handover notes. Raw property notes are never copied automatically.
              </p>
              <label className="mt-3 flex items-center gap-2.5 text-sm">
                <Checkbox
                  checked={includeOwnerNotes}
                  onCheckedChange={(value) => setIncludeOwnerNotes(Boolean(value))}
                />
                Include owner-written notes
              </label>
              {includeOwnerNotes ? (
                <div className="mt-4 space-y-3">
                  <div>
                    <Label htmlFor="booklet-owner-intro">Intro</Label>
                    <Textarea
                      id="booklet-owner-intro"
                      value={ownerIntro}
                      rows={3}
                      maxLength={5000}
                      placeholder="A warm hello and anything you'd want the next owners to know."
                      className="mt-1.5"
                      onChange={(event) => setOwnerIntro(event.target.value)}
                    />
                  </div>
                  {ownerEntries.map((entry, index) => (
                    <div key={index} className="rounded-[0.75rem] bg-muted/30 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`booklet-entry-title-${index}`}>Note title</Label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 px-2 text-muted-foreground"
                          onClick={() =>
                            setOwnerEntries((current) => current.filter((_, i) => i !== index))
                          }
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                          Remove
                        </Button>
                      </div>
                      <Input
                        id={`booklet-entry-title-${index}`}
                        value={entry.title}
                        maxLength={160}
                        className="mt-1.5 h-9"
                        onChange={(event) =>
                          setOwnerEntries((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, title: event.target.value } : item,
                            ),
                          )
                        }
                      />
                      <Label htmlFor={`booklet-entry-body-${index}`} className="mt-2 block">
                        Note text
                      </Label>
                      <Textarea
                        id={`booklet-entry-body-${index}`}
                        value={entry.body}
                        rows={3}
                        maxLength={5000}
                        className="mt-1.5"
                        onChange={(event) =>
                          setOwnerEntries((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, body: event.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 gap-1.5 px-3"
                    onClick={() => setOwnerEntries((current) => [...current, { title: "", body: "" }])}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    Add a note
                  </Button>
                </div>
              ) : null}
            </section>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="h-9 gap-1.5 px-4"
          disabled={pending || !source || !title.trim()}
          onClick={() => void runPreview()}
        >
          <Eye className="size-4" aria-hidden />
          Preview contents
        </Button>
        <Button
          type="button"
          className="h-9 gap-1.5 px-4"
          disabled={pending || !source || !title.trim()}
          onClick={() => void saveDraft()}
        >
          <Save className="size-4" aria-hidden />
          Save draft
        </Button>
        {editingDraftId ? (
          <a
            href={`/api/v1/properties/${propertyId}/booklets/${editingDraftId}/export/json`}
            download
            className={buttonVariants({ variant: "outline", className: "h-9 gap-1.5 px-4" })}
          >
            <Download className="size-4" aria-hidden />
            Export JSON
          </a>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-4"
            disabled
            title="Save a draft or open a saved draft to export it"
          >
            <Download className="size-4" aria-hidden />
            Export JSON
          </Button>
        )}
        {editingDraftId ? (
          <a
            href={`/api/v1/properties/${propertyId}/booklets/${editingDraftId}/export/pdf`}
            download
            className={buttonVariants({ variant: "outline", className: "h-9 gap-1.5 px-4" })}
          >
            <FileText className="size-4" aria-hidden />
            Export PDF
          </a>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-4"
            disabled
            title="Save a draft or open a saved draft to export it"
          >
            <FileText className="size-4" aria-hidden />
            Export PDF
          </Button>
        )}
        {editingDraftId ? (
          <Button type="button" variant="ghost" className="h-9 px-3" onClick={resetForm}>
            Start a new draft instead
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
          <h2 className="font-heading text-lg font-semibold text-foreground">Saved drafts</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Drafts remember your choices so you can revise them before exporting.
          </p>
          {drafts.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              No saved drafts for this property yet.
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {drafts.map((draft) => (
                <li
                  key={draft.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[0.75rem] bg-muted/30 p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{draft.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {draft.roomIds.length} {draft.roomIds.length === 1 ? "room" : "rooms"} ·{" "}
                      {draft.metricIds.length} {draft.metricIds.length === 1 ? "metric" : "metrics"} ·
                      Updated {formatUtcDateTime(draft.updatedAt)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-3"
                    onClick={() => openDraft(draft)}
                  >
                    {editingDraftId === draft.id ? "Editing" : "Open to revise"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
          <h2 className="font-heading text-lg font-semibold text-foreground">Booklet preview</h2>
          {preview ? (
            <div className="mt-3">
              <BookletPreview preview={preview} />
            </div>
          ) : (
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Choose what to include, then press Preview contents to see exactly what the booklet will carry.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
