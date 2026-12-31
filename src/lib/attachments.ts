export type AttachmentBadgeVariant =
  | "default"
  | "secondary"
  | "warning"
  | "success"
  | "info"
  | "outline";

export type AttachmentEntityType =
  | "item"
  | "maintenance_log"
  | "item_loan"
  | "project"
  | "task"
  | "project_expense"
  | "metric"
  | "dataset_row"
  | "room"
  | "room_change";

export type AttachmentKind =
  | "photo"
  | "inspiration"
  | "receipt"
  | "manual"
  | "warranty"
  | "invoice"
  | "other";

export interface AttachmentView {
  id: string;
  propertyId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  kind: AttachmentKind;
  filename: string;
  caption: string | null;
  mimeType: string;
  sizeBytes: number;
  thumbnailStorageKey?: string | null;
  hasThumbnail?: boolean;
  isPrimary: boolean;
  sortOrder: number;
  uploadedBy: string | null;
  createdAt: string;
}

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
] as const;

export const ATTACHMENT_KIND_OPTIONS: { value: AttachmentKind; label: string }[] = [
  { value: "photo", label: "Photo" },
  { value: "inspiration", label: "Inspiration" },
  { value: "receipt", label: "Receipt" },
  { value: "manual", label: "Manual" },
  { value: "warranty", label: "Warranty" },
  { value: "invoice", label: "Invoice" },
  { value: "other", label: "Other" },
];

const KIND_LABELS: Record<AttachmentKind, string> = {
  photo: "Photo",
  inspiration: "Inspiration",
  receipt: "Receipt",
  manual: "Manual",
  warranty: "Warranty",
  invoice: "Invoice",
  other: "Other",
};

export function attachmentKindLabel(kind: string): string {
  return KIND_LABELS[kind as AttachmentKind] ?? "File";
}

export function attachmentKindBadgeVariant(kind: string): AttachmentBadgeVariant {
  switch (kind) {
    case "photo":
      return "default";
    case "inspiration":
      return "info";
    case "receipt":
      return "warning";
    case "warranty":
      return "success";
    case "invoice":
      return "info";
    case "manual":
      return "secondary";
    default:
      return "outline";
  }
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith("image/");
}

export function isPdfMime(mimeType: string): boolean {
  return mimeType === "application/pdf";
}

export function canPreviewInline(mimeType: string): boolean {
  return isImageMime(mimeType) || isPdfMime(mimeType);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${unit}`;
}

function demoAssetUrl(pathname: string): string {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  return `${basePath}${pathname}`;
}

export function attachmentDownloadUrl(attachmentId: string): string {
  // Static demo builds have no attachment route; serve the bundled placeholder.
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
    return demoAssetUrl("/demo/placeholder.svg");
  }
  return `/api/v1/attachments/${attachmentId}`;
}

export function attachmentThumbnailUrl(attachmentId: string): string {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
    return demoAssetUrl("/demo/placeholder.svg");
  }
  return `/api/v1/attachments/${attachmentId}/thumbnail`;
}
