"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Download,
  FileText,
  ImageIcon,
  Paperclip,
  Star,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UploadDropzone } from "./upload-dropzone";
import { AttachmentPreviewDialog } from "./attachment-preview-dialog";
import {
  attachmentDownloadUrl,
  attachmentKindBadgeVariant,
  attachmentKindLabel,
  attachmentThumbnailUrl,
  formatFileSize,
  isImageMime,
  isPdfMime,
  type AttachmentEntityType,
  type AttachmentKind,
  type AttachmentView,
} from "@/lib/attachments";
import { cn } from "@/lib/utils";

interface AttachmentGalleryProps {
  propertyId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  initialAttachments?: AttachmentView[];
  canWrite?: boolean;
  /** Restrict the gallery to specific attachment kinds (e.g. inspiration only). */
  kinds?: AttachmentKind[];
  defaultKind?: AttachmentKind;
  heading?: string;
  description?: string;
  emptyText?: string;
  emptyHint?: string;
  className?: string;
}

async function messageFrom(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

function FileGlyph({ mimeType }: { mimeType: string }) {
  const Icon = isPdfMime(mimeType) ? FileText : Paperclip;
  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accent/70 via-secondary/70 to-muted/50">
      <Icon className="size-9 text-muted-foreground/70" strokeWidth={1.4} aria-hidden />
    </div>
  );
}

export function AttachmentGallery({
  propertyId,
  entityType,
  entityId,
  initialAttachments,
  canWrite = false,
  kinds,
  defaultKind = "photo",
  heading = "Photos and files",
  description = "Photos, receipts, and manuals kept with this record.",
  emptyText = "Nothing attached yet",
  emptyHint = "Photos, receipts, and manuals attached here will appear in this gallery.",
  className,
}: AttachmentGalleryProps) {
  const [attachments, setAttachments] = useState<AttachmentView[]>(initialAttachments ?? []);
  const [loading, setLoading] = useState(initialAttachments === undefined);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [preview, setPreview] = useState<AttachmentView | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pendingPrimary, setPendingPrimary] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    if (initialAttachments !== undefined) return;

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ propertyId, entityType, entityId });
        const response = await fetch(`/api/v1/attachments?${params.toString()}`);
        if (!response.ok) {
          if (!cancelled) setError(await messageFrom(response, "We couldn't load the files here."));
          return;
        }
        const body = (await response.json()) as { attachments?: AttachmentView[] };
        if (!cancelled) setAttachments(body.attachments ?? []);
      } catch {
        if (!cancelled) setError("We couldn't reach the server. Check your connection and try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [propertyId, entityType, entityId, initialAttachments]);

  const ordered = useMemo(
    () =>
      [...attachments]
        .filter((attachment) => !kinds || kinds.includes(attachment.kind))
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
    [attachments, kinds],
  );

  function handleUploaded(attachment: AttachmentView) {
    setError(null);
    setAttachments((current) => [attachment, ...current]);
    setAnnouncement(`Added ${attachment.filename}.`);
  }

  function handleUpdated(updated: AttachmentView) {
    setAttachments((current) =>
      current.map((attachment) => (attachment.id === updated.id ? updated : attachment)),
    );
    setPreview((current) => (current?.id === updated.id ? updated : current));
    setAnnouncement(`Updated ${updated.filename}.`);
  }

  function handleDeleted(attachmentId: string) {
    const removed = attachments.find((attachment) => attachment.id === attachmentId);
    setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
    if (removed) setAnnouncement(`Removed ${removed.filename}.`);
  }

  async function markAsPrimary(attachment: AttachmentView) {
    if (pendingPrimary) return;
    setPendingPrimary(attachment.id);
    setError(null);
    try {
      const response = await fetch(attachmentDownloadUrl(attachment.id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPrimary: true }),
      });
      if (!response.ok) {
        setError(await messageFrom(response, "We couldn't set that photo as the main one."));
        return;
      }
      setAttachments((current) =>
        current.map((item) =>
          item.id === attachment.id
            ? { ...item, isPrimary: true }
            : item.entityType === "item" && item.entityId === attachment.entityId
              ? { ...item, isPrimary: false }
              : item,
        ),
      );
      setAnnouncement(`${attachment.filename} is now the main photo.`);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setPendingPrimary(null);
    }
  }

  async function removeAttachment(attachment: AttachmentView) {
    if (pendingDelete) return;
    const confirmed = window.confirm(
      `Remove "${attachment.filename}"? This can't be undone.`,
    );
    if (!confirmed) return;
    setPendingDelete(attachment.id);
    setError(null);
    try {
      const response = await fetch(attachmentDownloadUrl(attachment.id), { method: "DELETE" });
      if (!response.ok) {
        setError(await messageFrom(response, "We couldn't remove that file. Try again."));
        return;
      }
      handleDeleted(attachment.id);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setPendingDelete(null);
    }
  }

  function openPreview(attachment: AttachmentView) {
    setPreview(attachment);
    setPreviewOpen(true);
  }

  return (
    <section className={cn("space-y-5", className)} aria-label={heading}>
      {canWrite ? (
        <UploadDropzone
          propertyId={propertyId}
          entityType={entityType}
          entityId={entityId}
          defaultKind={defaultKind}
          allowedKinds={kinds}
          heading={heading}
          description={description}
          emptyHint={
            kinds && kinds.length === 1
              ? "Images, PDF, TXT, CSV, or JSON. Files stay private to this home."
              : emptyHint
          }
          onUploaded={handleUploaded}
        />
      ) : (
        <div className="space-y-1">
          <h3 className="font-heading text-lg font-semibold text-foreground">{heading}</h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      )}

      {error ? (
        <p
          className="flex items-start gap-2 rounded-[0.75rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          <span>{error}</span>
        </p>
      ) : null}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10">
              <Skeleton className="aspect-[4/3] w-full rounded-none" />
              <div className="space-y-2 p-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : ordered.length === 0 ? (
        canWrite ? null : (
          <div className="flex flex-col items-center justify-center rounded-[1rem] border border-border bg-card px-6 py-8 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <ImageIcon className="size-4" strokeWidth={1.5} aria-hidden />
            </div>
            <p className="mt-3 font-heading text-base font-semibold text-foreground">
              {emptyText}
            </p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{emptyHint}</p>
          </div>
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {ordered.map((attachment) => {
            const showsPrimaryStar =
              canWrite && entityType === "item" && attachment.kind === "photo";
            return (
              <article
                key={attachment.id}
                className={cn(
                  "group overflow-hidden rounded-[1rem] bg-card ring-1 transition-colors",
                  attachment.isPrimary
                    ? "ring-primary/40"
                    : "ring-foreground/10 hover:ring-foreground/20",
                )}
              >
                <div className="relative">
                  <button
                    type="button"
                    className="relative block aspect-[4/3] w-full overflow-hidden bg-secondary/60 text-left"
                    onClick={() => openPreview(attachment)}
                    aria-label={`Preview ${attachment.filename}`}
                  >
                    {isImageMime(attachment.mimeType) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- authenticated thumbnail bytes cannot use next/image optimizer
                      <img
                        src={attachmentThumbnailUrl(attachment.id)}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <FileGlyph mimeType={attachment.mimeType} />
                    )}
                  </button>
                  <span className="pointer-events-none absolute top-3 left-3">
                    <Badge
                      variant={attachmentKindBadgeVariant(attachment.kind)}
                      className="border-foreground/30 bg-card/95 shadow-sm backdrop-blur-sm dark:bg-card/95"
                    >
                      {attachmentKindLabel(attachment.kind)}
                    </Badge>
                  </span>
                  {showsPrimaryStar ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      className="absolute top-2.5 right-2.5 bg-card/85 shadow-sm hover:bg-card"
                      aria-label={
                        attachment.isPrimary
                          ? `${attachment.filename} is the main photo`
                          : `Make ${attachment.filename} the main photo`
                      }
                      aria-pressed={attachment.isPrimary}
                      disabled={pendingPrimary === attachment.id}
                      onClick={() => void markAsPrimary(attachment)}
                    >
                      <Star
                        className={cn(attachment.isPrimary ? "fill-primary text-primary" : "text-muted-foreground")}
                        strokeWidth={1.5}
                        aria-hidden
                      />
                    </Button>
                  ) : null}
                </div>

                <div className="space-y-3 p-4">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openPreview(attachment)}
                      className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:text-primary"
                    >
                      {attachment.filename}
                    </button>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatFileSize(attachment.sizeBytes)}
                      {attachment.caption ? ` · ${attachment.caption}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7"
                      onClick={() => openPreview(attachment)}
                    >
                      Preview
                    </Button>
                    <a
                      href={attachmentDownloadUrl(attachment.id)}
                      download={attachment.filename}
                      className={buttonVariants({ variant: "ghost", size: "sm", className: "h-7" })}
                    >
                      <Download aria-hidden />
                      Download
                    </a>
                    {canWrite ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="ml-auto text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${attachment.filename}`}
                        disabled={pendingDelete === attachment.id}
                        onClick={() => void removeAttachment(attachment)}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <AttachmentPreviewDialog
        attachment={preview}
        open={previewOpen}
        onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) setPreview(null);
        }}
        canWrite={canWrite}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
      />

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
