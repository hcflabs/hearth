"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { AlertCircle, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  ATTACHMENT_KIND_OPTIONS,
  attachmentKindLabel,
  type AttachmentEntityType,
  type AttachmentKind,
  type AttachmentView,
} from "@/lib/attachments";

interface UploadDropzoneProps {
  propertyId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  defaultKind?: AttachmentKind;
  /** Restrict the kind picker to these values (e.g. only inspiration pins). */
  allowedKinds?: AttachmentKind[];
  heading?: string;
  description?: string;
  emptyHint?: string;
  onUploaded?: (attachment: AttachmentView) => void;
}

interface UploadEntry {
  id: string;
  name: string;
  progress: number;
  error: string | null;
}

function errorMessageFromResponse(status: number, response: unknown): string {
  if (response && typeof response === "object" && "error" in response) {
    const error = (response as { error?: { message?: unknown } }).error;
    if (error && typeof error.message === "string" && error.message.trim()) {
      return error.message;
    }
  }
  if (status === 401) return "Your session has expired. Sign in again to upload files.";
  if (status === 413) return "That file is too large. Try a smaller one.";
  return "We couldn't add that file. Try again in a moment.";
}

export function UploadDropzone({
  propertyId,
  entityType,
  entityId,
  defaultKind = "photo",
  allowedKinds,
  heading = "Photos and files",
  description = "Keep receipts, manuals, and photos together with this record.",
  emptyHint = "Images, PDF, TXT, CSV, or JSON. Files stay private to this home.",
  onUploaded,
}: UploadDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [kind, setKind] = useState<AttachmentKind>(defaultKind);
  const [uploads, setUploads] = useState<UploadEntry[]>([]);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const kindOptions = allowedKinds
    ? ATTACHMENT_KIND_OPTIONS.filter((option) => allowedKinds.includes(option.value))
    : ATTACHMENT_KIND_OPTIONS;
  const effectiveKind = kindOptions.some((option) => option.value === kind)
    ? kind
    : (kindOptions[0]?.value ?? defaultKind);

  function updateEntry(id: string, patch: Partial<UploadEntry>) {
    setUploads((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    );
  }

  function dismissEntry(id: string) {
    setUploads((current) => current.filter((entry) => entry.id !== id));
  }

  function uploadOne(file: File) {
    const entryId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setUploads((current) => [...current, { id: entryId, name: file.name, progress: 0, error: null }]);

    const form = new FormData();
    form.append("propertyId", propertyId);
    form.append("entityType", entityType);
    form.append("entityId", entityId);
    form.append("kind", effectiveKind);
    form.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/attachments");
    xhr.responseType = "json";

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.min(99, Math.round((event.loaded / event.total) * 100));
      updateEntry(entryId, { progress: percent });
    };

    xhr.onload = () => {
      const response =
        xhr.response ??
        (() => {
          try {
            return JSON.parse(xhr.responseText) as unknown;
          } catch {
            return null;
          }
        })();

      if (xhr.status >= 200 && xhr.status < 300) {
        updateEntry(entryId, { progress: 100 });
        const attachment =
          response && typeof response === "object" && "attachment" in response
            ? (response as { attachment?: AttachmentView }).attachment
            : undefined;
        if (attachment) onUploaded?.(attachment);
        setAnnouncement(`Added ${file.name}.`);
        setUploads((current) => current.filter((entry) => entry.id !== entryId));
        return;
      }

      updateEntry(entryId, {
        error: errorMessageFromResponse(xhr.status, response),
        progress: 0,
      });
    };

    xhr.onerror = () => {
      updateEntry(entryId, {
        error: "We couldn't reach the server. Check your connection and try again.",
        progress: 0,
      });
    };

    xhr.send(form);
  }

  function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      uploadOne(file);
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    handleFiles(event.dataTransfer.files);
  }

  return (
    <section aria-labelledby={`${inputId}-heading`} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h3 id={`${inputId}-heading`} className="font-heading text-lg font-semibold text-foreground">
            {heading}
          </h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-end gap-2">
          {kindOptions.length > 1 ? (
            <div className="space-y-1">
              <Label htmlFor={`${inputId}-kind`} className="text-xs text-muted-foreground">
                File type
              </Label>
              <Select
                items={kindOptions}
                value={effectiveKind}
                onValueChange={(value) => {
                  if (typeof value === "string") setKind(value as AttachmentKind);
                }}
              >
                <SelectTrigger id={`${inputId}-kind`} size="sm" className="w-[7.5rem]" aria-label="File type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kindOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <Button type="button" variant="default" size="sm" onClick={() => inputRef.current?.click()}>
            <Upload aria-hidden />
            Add files
          </Button>
        </div>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setDragging(false);
        }}
        onDrop={handleDrop}
        data-dragging={dragging ? "true" : "false"}
        className="rounded-[1rem] border border-dashed border-border bg-secondary/40 px-5 py-6 text-center transition-colors data-[dragging=true]:border-primary/60 data-[dragging=true]:bg-accent/60"
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={ALLOWED_UPLOAD_MIME_TYPES.join(",")}
          className="sr-only"
          onChange={(event) => handleFiles(event.target.files)}
        />
        <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Upload className="size-[18px]" strokeWidth={1.5} aria-hidden />
        </div>
        <p className="mt-3 text-sm text-foreground">
          Drop files here, or{" "}
          <button
            type="button"
            className="font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => inputRef.current?.click()}
          >
            choose files
          </button>
          .
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{emptyHint}</p>
      </div>

      {uploads.length > 0 ? (
        <ul className="space-y-2" aria-label="Uploads in progress">
          {uploads.map((entry) => (
            <li
              key={entry.id}
              className="rounded-[0.75rem] border border-border bg-card px-3 py-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-foreground">{entry.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {attachmentKindLabel(effectiveKind)}
                    </span>
                  </div>
                  {entry.error ? (
                    <p className="flex items-start gap-1.5 text-sm text-destructive" role="alert">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                      <span>{entry.error}</span>
                    </p>
                  ) : (
                    <Progress value={entry.progress} className="gap-2">
                      <ProgressLabel className="text-xs font-normal text-muted-foreground">
                        Uploading
                      </ProgressLabel>
                      <ProgressValue className="text-xs" />
                    </Progress>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Dismiss ${entry.name}`}
                  onClick={() => dismissEntry(entry.id)}
                >
                  <X aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
