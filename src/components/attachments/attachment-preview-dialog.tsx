"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Download, FileText, ImageIcon, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  attachmentDownloadUrl,
  attachmentKindBadgeVariant,
  attachmentKindLabel,
  canPreviewInline,
  formatFileSize,
  isImageMime,
  isPdfMime,
  type AttachmentView,
} from "@/lib/attachments";

interface AttachmentPreviewDialogProps {
  attachment: AttachmentView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canWrite?: boolean;
  onUpdated?: (attachment: AttachmentView) => void;
  onDeleted?: (attachmentId: string) => void;
}

function PrettyDate({ iso }: { iso: string }) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return (
    <>
      {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(
        date,
      )}
    </>
  );
}

async function errorText(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

export function AttachmentPreviewDialog({
  attachment,
  open,
  onOpenChange,
  canWrite = false,
  onUpdated,
  onDeleted,
}: AttachmentPreviewDialogProps) {
  const [caption, setCaption] = useState(attachment?.caption ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shownAttachmentId, setShownAttachmentId] = useState<string | null>(attachment?.id ?? null);

  if ((attachment?.id ?? null) !== shownAttachmentId) {
    setShownAttachmentId(attachment?.id ?? null);
    setCaption(attachment?.caption ?? "");
    setError(null);
    setNotice(null);
  }

  if (!attachment) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent />
      </Dialog>
    );
  }

  const url = attachmentDownloadUrl(attachment.id);
  const inline = canPreviewInline(attachment.mimeType);

  async function saveCaption(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attachment || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(attachmentDownloadUrl(attachment.id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caption: caption.trim() || null }),
      });
      if (!response.ok) {
        setError(await errorText(response, "We couldn't save that caption. Try again."));
        return;
      }
      const body = (await response.json()) as { attachment?: AttachmentView };
      if (body.attachment) {
        onUpdated?.(body.attachment);
        setCaption(body.attachment.caption ?? "");
      }
      setNotice("Caption saved.");
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteFile() {
    if (!attachment || deleting) return;
    const confirmed = window.confirm(
      `Remove "${attachment.filename}"? This can't be undone.`,
    );
    if (!confirmed) return;
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(attachmentDownloadUrl(attachment.id), { method: "DELETE" });
      if (!response.ok) {
        setError(await errorText(response, "We couldn't remove that file. Try again."));
        return;
      }
      onDeleted?.(attachment.id);
      onOpenChange(false);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto rounded-[1rem] p-5 sm:max-w-4xl">
        <DialogHeader className="gap-1.5 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={attachmentKindBadgeVariant(attachment.kind)}>
              {attachmentKindLabel(attachment.kind)}
            </Badge>
            <DialogTitle className="max-w-[32rem] truncate text-lg">{attachment.filename}</DialogTitle>
          </div>
          <DialogDescription>
            {formatFileSize(attachment.sizeBytes)} · Added <PrettyDate iso={attachment.createdAt} />
          </DialogDescription>
        </DialogHeader>

        {isImageMime(attachment.mimeType) ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated attachment bytes cannot use next/image optimizer
          <img
            src={url}
            alt={attachment.caption || attachment.filename}
            className="mx-auto max-h-[64vh] w-auto max-w-full rounded-[0.75rem] bg-secondary object-contain"
          />
        ) : isPdfMime(attachment.mimeType) ? (
          <iframe
            src={url}
            title={`Preview of ${attachment.filename}`}
            className="h-[64vh] w-full rounded-[0.75rem] border border-border bg-background"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-[1rem] bg-secondary/60 px-6 py-12 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileText className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <p className="max-w-sm text-sm text-muted-foreground">
              Preview isn&apos;t available for this file type. You can still download it.
            </p>
          </div>
        )}

        {inline ? (
          <p className="text-xs text-muted-foreground">
            <ImageIcon className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={1.5} aria-hidden />
            Previewed from this home&apos;s private files.
          </p>
        ) : null}

        {error ? (
          <p className="flex items-start gap-2 rounded-[0.75rem] bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            <span>{error}</span>
          </p>
        ) : null}

        {canWrite ? (
          <form className="space-y-2" onSubmit={saveCaption}>
            <Label htmlFor="attachment-caption" className="text-sm">
              Caption
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="attachment-caption"
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
                maxLength={500}
                placeholder="Add a short note about this file"
              />
              <Button type="submit" variant="secondary" disabled={saving} className="sm:w-auto">
                {saving ? "Saving…" : "Save caption"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
              {notice ?? "Captions help you remember why a file matters."}
            </p>
          </form>
        ) : attachment.caption ? (
          <p className="rounded-[0.75rem] bg-secondary/60 px-3 py-2 text-sm text-foreground">
            {attachment.caption}
          </p>
        ) : null}

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <a
              href={url}
              download={attachment.filename}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download aria-hidden />
              Download
            </a>
          </div>
          {canWrite ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void deleteFile()}
              disabled={deleting}
            >
              <Trash2 aria-hidden />
              {deleting ? "Removing…" : "Remove file"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
