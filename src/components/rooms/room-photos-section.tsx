"use client";

import { useState } from "react";
import { ImageIcon, ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  deleteRoomMedia,
  describeRoomsError,
  updateRoomMedia,
  uploadRoomMedia,
} from "@/lib/rooms-ui/api";
import type { RoomMediaCategory, RoomMediaView } from "@/lib/rooms-ui/types";
import { roomMediaSrc, roomPhotoSrc } from "@/lib/rooms-ui/format";
import { emptyToNull } from "@/lib/rooms-ui/validation";
import {
  ConfirmDialog,
  FieldError,
  FormAlert,
  RoomSectionCard,
  SectionEmpty,
} from "./ui";

const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

function photoSrc(photo: RoomMediaView): string {
  return roomPhotoSrc(photo) ?? photo.contentUrl;
}

function UploadPhotoDialog({
  open,
  onOpenChange,
  roomId,
  category,
  maxUploadMb,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  category: RoomMediaCategory;
  maxUploadMb: number;
  onUploaded: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");

  function reset() {
    setFile(null);
    setCaption("");
    setError("");
    setFieldError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFieldError("");
    if (!file) {
      setFieldError("Choose a photo to upload.");
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      setFieldError("That file isn't a photo. Add a JPG, PNG, WebP, or GIF image.");
      return;
    }
    if (file.size > maxUploadMb * 1024 * 1024) {
      setFieldError(`That photo is too large. Keep it under ${maxUploadMb} MB.`);
      return;
    }
    setPending(true);
    try {
      await uploadRoomMedia(roomId, {
        file,
        category,
        caption: emptyToNull(caption),
      });
      reset();
      onOpenChange(false);
      onUploaded();
    } catch (caught) {
      setError(describeRoomsError(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {category === "inspiration" ? "Add an inspirational photo" : "Add a photo"}
          </DialogTitle>
          <DialogDescription>
            JPG, PNG, WebP, or GIF up to {maxUploadMb} MB. Photos are stored with this room only.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={error} />
          <div>
            <Label htmlFor={`photo-file-${category}`}>Photo</Label>
            <Input
              id={`photo-file-${category}`}
              type="file"
              accept={ALLOWED_PHOTO_TYPES.join(",")}
              className="mt-1.5 h-auto py-1.5"
              aria-invalid={Boolean(fieldError)}
              onChange={(event) => {
                const chosen = event.target.files?.[0] ?? null;
                setFile(chosen);
                setFieldError("");
              }}
            />
            <FieldError message={fieldError} />
          </div>
          <div>
            <Label htmlFor={`photo-caption-${category}`}>Caption</Label>
            <Input
              id={`photo-caption-${category}`}
              value={caption}
              maxLength={500}
              placeholder="Optional — what this photo is showing"
              className="mt-1.5 h-9"
              onChange={(event) => setCaption(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Uploading..." : "Add photo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CaptionDialog({
  open,
  onOpenChange,
  roomId,
  photo,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  photo: RoomMediaView | null;
  onSaved: () => void;
}) {
  const [caption, setCaption] = useState(photo?.caption ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photo) return;
    setPending(true);
    setError("");
    try {
      await updateRoomMedia(roomId, photo.id, { caption: emptyToNull(caption) });
      onOpenChange(false);
      onSaved();
    } catch (caught) {
      setError(describeRoomsError(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit caption</DialogTitle>
          <DialogDescription>
            A short note about what this photo shows. Leave it blank to remove the caption.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={error} />
          <div>
            <Label htmlFor="photo-caption-edit">Caption</Label>
            <Input
              id="photo-caption-edit"
              value={caption}
              maxLength={500}
              placeholder="Optional caption"
              className="mt-1.5 h-9"
              onChange={(event) => setCaption(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Save caption"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RoomPhotosSection({
  roomId,
  category,
  photos,
  canWrite,
  maxUploadMb,
  onChanged,
}: {
  roomId: string;
  category: RoomMediaCategory;
  photos: RoomMediaView[];
  canWrite: boolean;
  maxUploadMb: number;
  onChanged: () => void;
}) {
  const isInspiration = category === "inspiration";
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<RoomMediaView | null>(null);
  const [captionTarget, setCaptionTarget] = useState<RoomMediaView | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RoomMediaView | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [removeError, setRemoveError] = useState("");

  async function confirmRemove() {
    if (!removeTarget) return;
    setRemovePending(true);
    setRemoveError("");
    try {
      await deleteRoomMedia(roomId, removeTarget.id);
      setRemoveTarget(null);
      setPreview((current) => (current?.id === removeTarget.id ? null : current));
      onChanged();
    } catch (caught) {
      setRemoveError(describeRoomsError(caught));
    } finally {
      setRemovePending(false);
    }
  }

  return (
    <RoomSectionCard
      id={isInspiration ? "inspiration" : "other-photos"}
      title={isInspiration ? "Inspirational photos" : "Other photos"}
      description={
        isInspiration
          ? "Colour, texture, and rooms that spark ideas — saved here for when it's time to plan."
          : "Progress shots, finishes, and existing conditions that aren't quite inspiration."
      }
      action={
        canWrite ? (
          <Button
            type="button"
            variant="outline"
            className="h-8 gap-1.5 px-3"
            onClick={() => setUploadOpen(true)}
          >
            <Plus className="size-3.5" aria-hidden />
            Add photo
          </Button>
        ) : null
      }
    >
      {photos.length === 0 ? (
        <SectionEmpty
          icon={
            isInspiration ? (
              <ImageIcon className="size-5" strokeWidth={1.5} aria-hidden />
            ) : (
              <ImagePlus className="size-5" strokeWidth={1.5} aria-hidden />
            )
          }
          title={isInspiration ? "No inspirational photos yet" : "No other photos yet"}
          description={
            isInspiration
              ? "Save a photo of a look or colour you love for this room."
              : "Add a photo of how the room looks today or how a project is going."
          }
          action={
            canWrite ? (
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 px-3"
                onClick={() => setUploadOpen(true)}
              >
                <Plus className="size-3.5" aria-hidden />
                Add photo
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="columns-2 gap-3 sm:columns-3">
          {photos.map((photo) => (
            <li key={photo.id} className="mb-3 break-inside-avoid">
              <figure className="overflow-hidden rounded-[0.9rem] bg-muted/20 ring-1 ring-foreground/10">
                <button
                  type="button"
                  className="block w-full focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
                  aria-label={
                    photo.caption ? `Open photo: ${photo.caption}` : `Open photo ${photo.filename}`
                  }
                  onClick={() => setPreview(photo)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- authenticated photo bytes cannot use the next/image optimizer */}
                  <img
                    src={photoSrc(photo)}
                    alt={photo.caption ?? photo.filename}
                    loading="lazy"
                    className="block w-full bg-muted/30"
                  />
                </button>
                {photo.caption ? (
                  <figcaption className="px-3 py-2 text-sm leading-5 text-muted-foreground">
                    {photo.caption}
                  </figcaption>
                ) : null}
                {canWrite ? (
                  <div className="flex items-center justify-end gap-1 px-2 pb-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Edit caption"
                      onClick={() => setCaptionTarget(photo)}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Remove photo"
                      onClick={() => setRemoveTarget(photo)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </figure>
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <>
          {uploadOpen ? (
            <UploadPhotoDialog
              open={uploadOpen}
              onOpenChange={setUploadOpen}
              roomId={roomId}
              category={category}
              maxUploadMb={maxUploadMb}
              onUploaded={onChanged}
            />
          ) : null}
          {captionTarget ? (
            <CaptionDialog
              open={captionTarget !== null}
              onOpenChange={(open) => {
                if (!open) setCaptionTarget(null);
              }}
              roomId={roomId}
              photo={captionTarget}
              onSaved={() => {
                setCaptionTarget(null);
                onChanged();
              }}
            />
          ) : null}
        </>
      ) : null}

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          {preview ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {preview.caption ?? (isInspiration ? "Inspirational photo" : "Photo")}
                </DialogTitle>
                <DialogDescription>{preview.filename}</DialogDescription>
              </DialogHeader>
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated photo bytes cannot use the next/image optimizer */}
              <img
                src={roomMediaSrc(preview.contentUrl) ?? preview.contentUrl}
                alt={preview.caption ?? preview.filename}
                className="max-h-[65vh] w-full rounded-[0.75rem] bg-muted/30 object-contain"
              />
              {canWrite ? (
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setPreview(null);
                      setCaptionTarget(preview);
                    }}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    Edit caption
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={() => {
                      setPreview(null);
                      setRemoveTarget(preview);
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    Remove photo
                  </Button>
                </DialogFooter>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveTarget(null);
            setRemoveError("");
          }
        }}
        title="Remove this photo?"
        description={
          removeTarget
            ? `"${removeTarget.caption ?? removeTarget.filename}" will be removed from this room.`
            : ""
        }
        confirmLabel="Remove photo"
        pending={removePending}
        error={removeError}
        onConfirm={confirmRemove}
      />
    </RoomSectionCard>
  );
}
