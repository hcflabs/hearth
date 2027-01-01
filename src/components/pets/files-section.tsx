"use client";

import { useEffect, useRef, useState } from "react";
import { FileImage, FileText, ImagePlus, Star, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  deleteFile,
  describePetsError,
  listFiles,
  listHealthRecords,
  PetsApiError,
  updateFile,
  uploadFile,
} from "@/lib/pets-ui/api";
import {
  formatBytes,
  formatPetDate,
  healthProcedureLabel,
  isImageMimeType,
  petFileImageSrc,
  petFileKindLabel,
  PET_FILE_KIND_OPTIONS,
  PET_UPLOAD_ACCEPT,
} from "@/lib/pets-ui/format";
import type { HealthRecord, PetFile, PetFileKind } from "@/lib/pets-ui/types";
import {
  emptyToNull,
  filePatchSchema,
  parseIssues,
  validateUpload,
  type IssueMap,
} from "@/lib/pets-ui/validation";
import {
  ConfirmDialog,
  DialogActions,
  FieldError,
  FormAlert,
  PetFormDialog,
  PetSectionCard,
  SectionEmpty,
  SectionError,
  SectionLoading,
} from "./ui";

interface FilesSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

const NO_HEALTH_RECORD = "__none__";

export function FilesSection({ petId, canWrite, onPetChanged }: FilesSectionProps) {
  const [files, setFiles] = useState<PetFile[]>([]);
  const [healthRecords, setHealthRecords] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFileState, setUploadFileState] = useState<File | null>(null);
  const [uploadKind, setUploadKind] = useState<PetFileKind>("photo");
  const [uploadHealthRecordId, setUploadHealthRecordId] = useState(NO_HEALTH_RECORD);
  const [uploadCaption, setUploadCaption] = useState("");
  const [uploadPrimary, setUploadPrimary] = useState(false);
  const [uploadPending, setUploadPending] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadIssues, setUploadIssues] = useState<IssueMap>({});

  const [captionTarget, setCaptionTarget] = useState<PetFile | null>(null);
  const [captionValue, setCaptionValue] = useState("");
  const [captionPending, setCaptionPending] = useState(false);
  const [captionError, setCaptionError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<PetFile | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [primaryPending, setPrimaryPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listFiles(petId);
        if (requestId.current !== current) return;
        setFiles(response.files);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
      void listHealthRecords(petId, { limit: 200 })
        .then((response) => {
          if (requestId.current === current) setHealthRecords(response.healthRecords);
        })
        .catch(() => {
          if (requestId.current === current) setHealthRecords([]);
        });
    }
    void load();
  }, [petId, reloadToken]);

  function openUpload() {
    setUploadFileState(null);
    setUploadKind("photo");
    setUploadHealthRecordId(NO_HEALTH_RECORD);
    setUploadCaption("");
    setUploadPrimary(false);
    setUploadError("");
    setUploadIssues({});
    setUploadOpen(true);
    void listHealthRecords(petId, { limit: 200 })
      .then((response) => setHealthRecords(response.healthRecords))
      .catch(() => {
        // Keep the previously loaded options if this refresh fails.
      });
  }

  function updateUploadIssue(key: keyof IssueMap) {
    setUploadIssues((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function submitUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError("");
    setUploadIssues({});
    if (!uploadFileState) {
      setUploadIssues({ file: ["Choose a file."] });
      setUploadError("Choose a file to upload.");
      return;
    }
    const normalizedMime = uploadFileState.type.split(";")[0]?.trim().toLowerCase() ?? "";
    const uploadIssues = validateUpload({
      kind: uploadKind,
      filename: uploadFileState.name,
      mimeType: normalizedMime || "application/octet-stream",
      sizeBytes: uploadFileState.size,
    });
    if (Object.keys(uploadIssues).length > 0) {
      setUploadIssues(uploadIssues);
      setUploadError("Please check the highlighted fields.");
      return;
    }
    const healthRecordId =
      uploadHealthRecordId === NO_HEALTH_RECORD ? null : uploadHealthRecordId;
    const isPrimary = uploadKind === "photo" && !healthRecordId && uploadPrimary;
    setUploadPending(true);
    try {
      await uploadFile(petId, {
        file: uploadFileState,
        kind: uploadKind,
        healthRecordId,
        caption: emptyToNull(uploadCaption),
        isPrimary,
      });
      setUploadOpen(false);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setUploadError(describePetsError(caught));
      if (caught instanceof PetsApiError) setUploadIssues(caught.issues);
    } finally {
      setUploadPending(false);
    }
  }

  async function makePrimary(file: PetFile) {
    setPrimaryPending(file.id);
    setActionError("");
    try {
      await updateFile(petId, file.id, { isPrimary: true });
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setActionError(describePetsError(caught));
    } finally {
      setPrimaryPending(null);
    }
  }

  async function submitCaption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!captionTarget) return;
    setCaptionError("");
    const payload = { caption: emptyToNull(captionValue) };
    const parsed = parseIssues(filePatchSchema, payload);
    if (!parsed.data) {
      setCaptionError(Object.values(parsed.issues).flat()[0] ?? "Check that caption.");
      return;
    }
    setCaptionPending(true);
    try {
      await updateFile(petId, captionTarget.id, parsed.data);
      setCaptionTarget(null);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setCaptionError(describePetsError(caught));
    } finally {
      setCaptionPending(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteFile(petId, deleteTarget.id);
      setDeleteTarget(null);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  const uploadPrimaryEligible =
    uploadKind === "photo" && uploadHealthRecordId === NO_HEALTH_RECORD;

  const healthRecordOptions = [
    { value: NO_HEALTH_RECORD, label: "Pet-level (no health record)" },
    ...healthRecords.map((record) => ({
      value: record.id,
      label: `${record.procedureName ?? healthProcedureLabel(record.procedureType)} · ${formatPetDate(record.performedOn)}`,
    })),
  ];

  return (
    <PetSectionCard
      title="Photos and documents"
      description="Profile photos, medical paperwork, insurance files, and anything else worth keeping close."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openUpload}>
            <Upload className="size-4" strokeWidth={1.5} aria-hidden />
            Upload file
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={3} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : files.length === 0 ? (
        <SectionEmpty
          icon={<ImagePlus className="size-5" strokeWidth={1.5} aria-hidden />}
          title="Nothing uploaded yet"
          description="Upload a profile photo or a medical document and it will appear in this gallery."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openUpload}>
                <Upload className="size-4" strokeWidth={1.5} aria-hidden />
                Upload file
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {actionError ? <FormAlert message={actionError} /> : null}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {files.map((file) => {
              const imageSrc = petFileImageSrc(file);
              const canBePrimary = file.kind === "photo" && !file.healthRecordId;
              return (
                <li
                  key={file.id}
                  className={`overflow-hidden rounded-[1rem] bg-card ring-1 ${
                    file.isPrimary ? "ring-primary/40" : "ring-foreground/10"
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-secondary/50">
                    {imageSrc ? (
                      <a
                        href={imageSrc}
                        target="_blank"
                        rel="noreferrer"
                        className="block h-full w-full"
                        aria-label={`Open ${file.filename}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated pet file bytes cannot use next/image optimizer */}
                        <img
                          src={imageSrc}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      </a>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground/70">
                        {isImageMimeType(file.mimeType) ? (
                          <FileImage className="size-10" strokeWidth={1.5} aria-hidden />
                        ) : (
                          <FileText className="size-10" strokeWidth={1.5} aria-hidden />
                        )}
                      </div>
                    )}
                    <span className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <Badge variant="secondary" className="border-foreground/20 bg-card/95 shadow-sm">
                        {petFileKindLabel(file.kind)}
                      </Badge>
                      {file.isPrimary ? (
                        <Badge className="border-foreground/20 bg-card/95 shadow-sm">
                          Primary
                        </Badge>
                      ) : null}
                    </span>
                    {canWrite && canBePrimary && !file.isPrimary ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon-sm"
                        className="absolute top-2.5 right-2.5 bg-card/90 shadow-sm"
                        aria-label={`Make ${file.filename} the primary photo`}
                        disabled={primaryPending === file.id}
                        onClick={() => void makePrimary(file)}
                      >
                        <Star className="size-3.5" strokeWidth={1.5} aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                  <div className="space-y-2 p-4">
                    <div>
                      <p className="truncate text-sm font-medium text-foreground" title={file.filename}>
                        {file.filename}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatBytes(file.sizeBytes)}
                        {file.healthRecordId ? " · Linked to a health record" : ""}
                      </p>
                    </div>
                    {file.caption ? (
                      <p className="text-sm leading-5 text-muted-foreground">{file.caption}</p>
                    ) : null}
                    {canWrite ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCaptionError("");
                            setCaptionValue(file.caption ?? "");
                            setCaptionTarget(file);
                          }}
                        >
                          Edit caption
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Delete ${file.filename}`}
                          onClick={() => {
                            setDeleteError("");
                            setDeleteTarget(file);
                          }}
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <PetFormDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        title="Upload a file"
        description="Images are cleaned of location metadata before they are stored."
      >
        <form className="space-y-4" onSubmit={submitUpload} noValidate>
          <FormAlert message={uploadError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="pet-file">File</Label>
              <Input
                id="pet-file"
                type="file"
                accept={PET_UPLOAD_ACCEPT}
                className="mt-1.5"
                aria-invalid={Boolean(uploadIssues.file?.[0])}
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  setUploadFileState(selected);
                  updateUploadIssue("file");
                }}
              />
              <FieldError message={uploadIssues.file?.[0]} />
              <p className="mt-1 text-xs text-muted-foreground">
                Images, PDF, plain text, CSV, or JSON.
              </p>
            </div>
            <div>
              <Label htmlFor="pet-file-kind">Kind</Label>
              <Select
                items={[...PET_FILE_KIND_OPTIONS]}
                value={uploadKind}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    const next = value as PetFileKind;
                    setUploadKind(next);
                    updateUploadIssue("kind");
                    if (next !== "photo") setUploadPrimary(false);
                  }
                }}
              >
                <SelectTrigger
                  id="pet-file-kind"
                  className="mt-1.5 h-9 w-full"
                  aria-invalid={Boolean(uploadIssues.kind?.[0])}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PET_FILE_KIND_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={uploadIssues.kind?.[0]} />
            </div>
            <div>
              <Label htmlFor="pet-file-health-record">Attach to</Label>
              <Select
                items={healthRecordOptions}
                value={uploadHealthRecordId}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    setUploadHealthRecordId(value);
                    updateUploadIssue("healthRecordId");
                    if (value !== NO_HEALTH_RECORD) setUploadPrimary(false);
                  }
                }}
              >
                <SelectTrigger id="pet-file-health-record" className="mt-1.5 h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {healthRecordOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={uploadIssues.healthRecordId?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="pet-file-caption">Caption</Label>
              <Input
                id="pet-file-caption"
                value={uploadCaption}
                maxLength={500}
                placeholder="Optional — what is this?"
                className="mt-1.5 h-9"
                aria-invalid={Boolean(uploadIssues.caption?.[0])}
                onChange={(event) => {
                  setUploadCaption(event.target.value);
                  updateUploadIssue("caption");
                }}
              />
              <FieldError message={uploadIssues.caption?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={uploadPrimary}
                  disabled={!uploadPrimaryEligible}
                  onCheckedChange={(checked) => setUploadPrimary(Boolean(checked))}
                />
                Use as the primary profile photo
              </label>
              {!uploadPrimaryEligible ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Only a pet-level photo can be the primary profile photo.
                </p>
              ) : null}
            </div>
          </div>
          <DialogActions
            pending={uploadPending}
            submitLabel="Upload"
            onCancel={() => setUploadOpen(false)}
          />
        </form>
      </PetFormDialog>

      <PetFormDialog
        open={Boolean(captionTarget)}
        onOpenChange={(open) => {
          if (!open) setCaptionTarget(null);
        }}
        title="Edit caption"
        description="A short note about this file."
      >
        <form className="space-y-4" onSubmit={submitCaption} noValidate>
          <FormAlert message={captionError} />
          <div>
            <Label htmlFor="pet-file-caption-edit">Caption</Label>
            <Input
              id="pet-file-caption-edit"
              value={captionValue}
              maxLength={500}
              className="mt-1.5 h-9"
              onChange={(event) => setCaptionValue(event.target.value)}
            />
          </div>
          <DialogActions
            pending={captionPending}
            submitLabel="Save caption"
            onCancel={() => setCaptionTarget(null)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this file?"
        description="The file and its stored copy are permanently removed."
        confirmLabel="Delete file"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
