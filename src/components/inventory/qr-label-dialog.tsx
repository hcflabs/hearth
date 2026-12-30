"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, Printer, QrCode } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface ItemLabelData {
  itemId: string;
  assetTag: string;
  url: string;
  qrDataUrl: string;
}

interface QrLabelDialogProps {
  itemId: string;
  itemName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

async function fetchLabel(itemId: string): Promise<ItemLabelData> {
  const response = await fetch(`/api/v1/items/${itemId}/label`, { method: "POST" });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(body.error?.message ?? "We couldn't build that label. Try again.");
  }
  const body = (await response.json()) as { label: ItemLabelData };
  return body.label;
}

export function QrLabelDialog({ itemId, itemName, open, onOpenChange }: QrLabelDialogProps) {
  const [label, setLabel] = useState<ItemLabelData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const loadLabel = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setLabel(await fetchLabel(itemId));
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : "We couldn't build that label. Check your connection and try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    if (!open || label || loading) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const next = await fetchLabel(itemId);
        if (!cancelled) setLabel(next);
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof Error && caught.message
              ? caught.message
              : "We couldn't build that label. Check your connection and try again.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // Intentionally only re-run when the dialog opens or the item changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId]);

  async function copyLink() {
    if (!label) return;
    try {
      await navigator.clipboard.writeText(label.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("We couldn't copy the link automatically. Select it and copy it by hand.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>QR label for {itemName}</DialogTitle>
          <DialogDescription>
            Print this label and stick it on the item. Scanning it opens the item&apos;s page.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-col items-center gap-3 rounded-[1rem] bg-muted/30 px-6 py-10 text-center">
            <QrCode className="size-6 animate-pulse text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">Building your label…</p>
          </div>
        ) : error ? (
          <div className="space-y-3 rounded-[1rem] bg-destructive/10 px-4 py-4 text-sm text-destructive">
            <p role="alert">{error}</p>
            <Button type="button" variant="outline" className="h-8 px-3" onClick={() => void loadLabel()}>
              Try again
            </Button>
          </div>
        ) : label ? (
          <>
            <div
              data-print-label
              className="mx-auto w-full max-w-[280px] rounded-[1rem] border border-border bg-card p-4 text-foreground"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                <span className="font-heading text-sm font-semibold tracking-tight">Hearth</span>
                <span className="text-[0.65rem] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                  Asset label
                </span>
              </div>
              <div className="mt-3 flex flex-col items-center text-center">
                <p className="line-clamp-2 font-heading text-base font-semibold leading-snug">
                  {itemName}
                </p>
                <p className="mt-1 font-mono text-sm tracking-wide text-muted-foreground">
                  {label.assetTag}
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={label.qrDataUrl}
                  alt={`QR code linking to ${itemName}`}
                  className="mt-3 size-40 rounded-[0.5rem] bg-white p-1"
                />
                <p className="mt-2 break-all text-[0.65rem] leading-4 text-muted-foreground">
                  {label.url}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void copyLink()}
                className={buttonVariants({ variant: "outline", className: "h-8 gap-1.5 px-3" })}
              >
                {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copied ? "Link copied" : "Copy link"}
              </button>
              <a
                href={label.qrDataUrl}
                download={`hearth-${label.assetTag}.png`}
                className={buttonVariants({ variant: "outline", className: "h-8 gap-1.5 px-3" })}
              >
                <Download className="size-3.5" aria-hidden />
                Save image
              </a>
            </div>
          </>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" className="h-9 px-3" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            type="button"
            className="h-9 gap-1.5 px-4"
            disabled={!label}
            onClick={() => window.print()}
          >
            <Printer className="size-4" aria-hidden />
            Print label
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
