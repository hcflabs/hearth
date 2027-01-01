"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export const EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON =
  "Add sitting instructions first — once there's something to share, you can export it as a PDF.";

export interface ExportSittingInstructionsActionState {
  disabled: boolean;
  reason: string | null;
}

/** Decides whether the Export PDF action is available and why not. */
export function exportSittingInstructionsState(input: {
  loading: boolean;
  error: boolean;
  count: number;
}): ExportSittingInstructionsActionState {
  if (input.loading) {
    return { disabled: true, reason: "Loading sitting instructions…" };
  }
  if (input.error) {
    return { disabled: true, reason: "Sitting instructions couldn't be loaded yet." };
  }
  if (input.count === 0) {
    return { disabled: true, reason: EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON };
  }
  return { disabled: false, reason: null };
}

interface ExportSittingInstructionsButtonProps {
  disabled: boolean;
  disabledReason: string | null;
  exporting: boolean;
  onExport: () => void;
}

/**
 * Secondary print action for the sitting instructions view. When disabled the
 * wrapper keeps the reason reachable on hover (disabled buttons swallow
 * pointer events) and announces it via `aria-describedby`.
 */
export function ExportSittingInstructionsButton({
  disabled,
  disabledReason,
  exporting,
  onExport,
}: ExportSittingInstructionsButtonProps) {
  const button = (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="gap-1.5"
      disabled={disabled || exporting}
      title={disabled && disabledReason ? disabledReason : undefined}
      aria-describedby={disabled ? "export-pdf-disabled-reason" : undefined}
      onClick={onExport}
    >
      <Download className="size-4" strokeWidth={1.5} aria-hidden />
      {exporting ? "Preparing PDF…" : "Export PDF"}
    </Button>
  );

  if (!disabled) return button;

  const reason = disabledReason ?? EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON;
  return (
    <span className="inline-flex" title={reason}>
      {button}
      <span id="export-pdf-disabled-reason" className="sr-only">
        {reason}
      </span>
    </span>
  );
}
