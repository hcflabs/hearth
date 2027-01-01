"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Mail, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  describePetsError,
  emailSitterHandoff,
  getSitterHandoff,
  sitterHandoffExportUrl,
} from "@/lib/pets-ui/api";
import type { SitterHandoff } from "@/lib/pets-ui/types";
import {
  renderSitterHandoffHtml,
  sitterHandoffFileName,
} from "@/lib/pets/sitterHandoff";
import { FieldError, FormAlert, SectionError, SectionLoading } from "./ui";

interface SitterHandoffDialogProps {
  petId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SitterHandoffDialog({
  petId,
  open,
  onOpenChange,
}: SitterHandoffDialogProps) {
  const [handoff, setHandoff] = useState<SitterHandoff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState<"html" | "txt" | null>(null);

  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailPending, setEmailPending] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailNotice, setEmailNotice] = useState("");

  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      setDownloadError("");
      setEmailError("");
      setEmailNotice("");
      try {
        const result = await getSitterHandoff(petId);
        if (cancelled) return;
        setHandoff(result);
      } catch (caught) {
        if (cancelled) return;
        setHandoff(null);
        setError(describePetsError(caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, petId, reloadToken]);

  const previewHtml = useMemo(
    () => (handoff ? renderSitterHandoffHtml(handoff) : ""),
    [handoff],
  );

  function handlePrint() {
    const frame = frameRef.current;
    if (!frame?.contentWindow) {
      setDownloadError("Your browser blocked the print view. Download the HTML and print it instead.");
      return;
    }
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch {
      setDownloadError("Your browser blocked the print dialog. Download the HTML and print it instead.");
    }
  }

  async function handleDownload(format: "html" | "txt") {
    if (!handoff) return;
    setDownloadError("");
    setDownloading(format);
    try {
      const response = await fetch(sitterHandoffExportUrl(petId, format), {
        credentials: "same-origin",
      });
      if (!response.ok) {
        throw new Error("We couldn't prepare that file just now. Try again in a moment.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? sitterHandoffFileName(handoff, format);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (caught) {
      setDownloadError(
        caught instanceof Error
          ? caught.message
          : "We couldn't prepare that file just now. Try again in a moment.",
      );
    } finally {
      setDownloading(null);
    }
  }

  async function submitEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError("");
    setEmailNotice("");
    const to = emailTo.trim();
    if (!to) {
      setEmailError("Add an email address for the sitter.");
      return;
    }
    setEmailPending(true);
    try {
      const result = await emailSitterHandoff(petId, {
        to,
        ...(emailSubject.trim() ? { subject: emailSubject.trim() } : {}),
        ...(emailMessage.trim() ? { message: emailMessage.trim() } : {}),
      });
      setEmailNotice(`Sent the redacted handoff to ${result.to}.`);
      setEmailTo("");
      setEmailSubject("");
      setEmailMessage("");
    } catch (caught) {
      setEmailError(describePetsError(caught));
    } finally {
      setEmailPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Sitter handoff preview</DialogTitle>
          <DialogDescription>
            This is exactly what a sitter receives. Only fields marked sitter-safe are included —
            insurance, microchip, health history, vaccinations, weight history, and uploaded files
            stay private.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <SectionLoading rows={3} />
        ) : error ? (
          <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
        ) : handoff ? (
          <>
            <div className="overflow-hidden rounded-[0.75rem] bg-white ring-1 ring-foreground/10">
              <iframe
                ref={frameRef}
                title="Sitter handoff preview"
                srcDoc={previewHtml}
                className="h-[420px] w-full border-0 bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 px-3"
                onClick={handlePrint}
              >
                <Printer className="size-3.5" strokeWidth={1.5} aria-hidden />
                Print
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 px-3"
                disabled={downloading !== null}
                onClick={() => void handleDownload("html")}
              >
                <Download className="size-3.5" strokeWidth={1.5} aria-hidden />
                {downloading === "html" ? "Preparing..." : "Download HTML"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 px-3"
                disabled={downloading !== null}
                onClick={() => void handleDownload("txt")}
              >
                <Download className="size-3.5" strokeWidth={1.5} aria-hidden />
                {downloading === "txt" ? "Preparing..." : "Download text"}
              </Button>
            </div>
            <FormAlert message={downloadError} />

            <form
              className="space-y-3 rounded-[0.75rem] bg-muted/20 p-4 ring-1 ring-foreground/10"
              onSubmit={submitEmail}
              noValidate
            >
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden />
                <h3 className="font-heading text-base font-semibold text-foreground">
                  Email this handoff
                </h3>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">
                Sends the same redacted document shown above. No files are attached.
              </p>
              <FormAlert message={emailError} />
              <FormAlert message={emailNotice} tone="notice" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="sitter-handoff-email-to">Sitter email</Label>
                  <Input
                    id="sitter-handoff-email-to"
                    type="email"
                    value={emailTo}
                    className="mt-1.5 h-9"
                    placeholder="sitter@example.com"
                    onChange={(event) => setEmailTo(event.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="sitter-handoff-email-subject">Subject (optional)</Label>
                  <Input
                    id="sitter-handoff-email-subject"
                    value={emailSubject}
                    maxLength={150}
                    className="mt-1.5 h-9"
                    placeholder="Pet care instructions"
                    onChange={(event) => setEmailSubject(event.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="sitter-handoff-email-message">Note (optional)</Label>
                <Textarea
                  id="sitter-handoff-email-message"
                  value={emailMessage}
                  maxLength={2000}
                  rows={2}
                  className="mt-1.5"
                  placeholder="A short note to go with the handoff"
                  onChange={(event) => setEmailMessage(event.target.value)}
                />
              </div>
              {!emailTo.trim() && emailError ? (
                <FieldError message="Add an email address for the sitter." />
              ) : null}
              <div className="flex justify-end">
                <Button type="submit" className="h-9 px-4" disabled={emailPending}>
                  {emailPending ? "Sending..." : "Send email"}
                </Button>
              </div>
            </form>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
