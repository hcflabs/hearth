"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Armchair,
  ExternalLink,
  FolderKanban,
  Package,
  Pencil,
  Plus,
  Unlink,
} from "lucide-react";
import { AttachmentGallery } from "@/components/attachments/attachment-gallery";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type AttachmentKind, type AttachmentView } from "@/lib/attachments";
import { formatDate, itemConditionLabel, itemStatusBadgeVariant, itemStatusLabel } from "@/lib/items";
import {
  projectPriorityBadgeVariant,
  projectPriorityLabel,
  projectStatusBadgeVariant,
  projectStatusLabel,
} from "@/lib/projects";
import { isHexColor, roomTypeLabel } from "@/lib/rooms";
import { RoomChangeBoard, type RoomChangeRow } from "./room-change-board";
import { RoomForm } from "./room-form";

export interface RoomDesignData {
  id: string;
  propertyId: string;
  name: string;
  roomType: string;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
}

export interface RoomProjectRow {
  linkId: string;
  projectId: string;
  projectName: string;
  projectStatus: string;
  projectPriority: string;
  targetDate: string | null;
}

export interface RoomProjectOption {
  id: string;
  name: string;
}

export interface RoomItemRow {
  id: string;
  name: string;
  assetTag: string | null;
  status: string;
  condition: string;
}

interface RoomDesignBoardProps {
  propertyId: string;
  propertySlug: string;
  room: RoomDesignData;
  attachments: AttachmentView[];
  linkedProjects: RoomProjectRow[];
  projectOptions: RoomProjectOption[];
  changes: RoomChangeRow[];
  items: RoomItemRow[];
  canWrite: boolean;
}

const INSPIRATION_KINDS: AttachmentKind[] = ["inspiration"];
const OTHER_KINDS: AttachmentKind[] = ["photo", "other", "receipt", "manual", "warranty", "invoice"];
const NONE_VALUE = "__none__";

async function errorFrom(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

function PaintCard({ room }: { room: RoomDesignData }) {
  const swatch = isHexColor(room.paintColorHex) ? room.paintColorHex : null;
  const details = [
    ["Colour", room.paintColor],
    ["Brand", room.paintBrand],
    ["Finish", room.paintFinish],
    ["Code", room.paintCode],
  ].filter(([, value]) => Boolean(value));

  return (
    <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10" aria-label="Paint and finish">
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold text-foreground">Paint &amp; finish</h2>
        <p className="text-sm text-muted-foreground">What&apos;s on the walls now, or what you want next.</p>
      </div>

      {swatch || details.length > 0 ? (
        <div className="mt-4 flex items-start gap-4">
          <div
            aria-hidden
            className="size-16 shrink-0 rounded-[0.75rem] border border-border shadow-sm"
            style={swatch ? { backgroundColor: swatch } : undefined}
          />
          <dl className="grid flex-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p className="mt-4 rounded-[0.75rem] bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          No paint or finish recorded yet.
        </p>
      )}
    </section>
  );
}

export function RoomDesignBoard({
  propertyId,
  propertySlug,
  room,
  attachments,
  linkedProjects: initialLinkedProjects,
  projectOptions,
  changes,
  items,
  canWrite,
}: RoomDesignBoardProps) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [linkedProjects, setLinkedProjects] = useState<RoomProjectRow[]>(initialLinkedProjects);
  const [selectedProject, setSelectedProject] = useState(NONE_VALUE);

  const availableProjects = useMemo(
    () =>
      projectOptions.filter(
        (project) => !linkedProjects.some((linked) => linked.projectId === project.id),
      ),
    [projectOptions, linkedProjects],
  );
  const projectSelectItems = useMemo(
    () => [
      { value: NONE_VALUE, label: availableProjects.length > 0 ? "Choose a project" : "No projects left to link" },
      ...availableProjects.map((project) => ({ value: project.id, label: project.name })),
    ],
    [availableProjects],
  );
  const allProjectOptions = useMemo(() => {
    const map = new Map<string, RoomProjectOption>();
    for (const project of projectOptions) map.set(project.id, { id: project.id, name: project.name });
    for (const project of linkedProjects) {
      if (!map.has(project.projectId)) {
        map.set(project.projectId, { id: project.projectId, name: project.projectName });
      }
    }
    return [...map.values()];
  }, [projectOptions, linkedProjects]);

  const inspirationAttachments = useMemo(
    () => attachments.filter((attachment) => attachment.kind === "inspiration"),
    [attachments],
  );
  const otherAttachments = useMemo(
    () => attachments.filter((attachment) => attachment.kind !== "inspiration"),
    [attachments],
  );

  async function linkProject() {
    if (selectedProject === NONE_VALUE || pending) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/rooms/${room.id}/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: selectedProject }),
      });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't link that project. Try again."));
        return;
      }
      const body = (await response.json()) as { link?: RoomProjectRow };
      const project = projectOptions.find((option) => option.id === selectedProject);
      if (body.link) {
        setLinkedProjects((current) => [
          { ...body.link!, projectName: body.link?.projectName ?? project?.name ?? "Project" },
          ...current,
        ]);
      } else if (project) {
        setLinkedProjects((current) => [
          {
            linkId: project.id,
            projectId: project.id,
            projectName: project.name,
            projectStatus: "planned",
            projectPriority: "medium",
            targetDate: null,
          },
          ...current,
        ]);
      }
      setSelectedProject(NONE_VALUE);
      setNotice("Project linked to this room.");
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function unlinkProject(project: RoomProjectRow) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/rooms/${room.id}/projects/${project.projectId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't unlink that project. Try again."));
        return;
      }
      setLinkedProjects((current) => current.filter((item) => item.projectId !== project.projectId));
      setNotice("Project unlinked from this room.");
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function archiveRoom() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/rooms/${room.id}`, { method: "DELETE" });
      if (!response.ok) {
        setError(await errorFrom(response, "We couldn't archive that room. Try again."));
        setArchiveOpen(false);
        return;
      }
      router.push(`/p/${propertySlug}/rooms`);
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
      setArchiveOpen(false);
    } finally {
      setPending(false);
    }
  }

  const roomFormValue = {
    id: room.id,
    name: room.name,
    roomType: room.roomType,
    notes: room.notes,
    paintColor: room.paintColor,
    paintColorHex: room.paintColorHex,
    paintBrand: room.paintBrand,
    paintFinish: room.paintFinish,
    paintCode: room.paintCode,
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <Link
            href={`/p/${propertySlug}/rooms`}
            className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground hover:text-foreground"
          >
            Rooms
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {room.name}
            </h1>
            <Badge variant="secondary">{roomTypeLabel(room.roomType)}</Badge>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            A living board for ideas, paint, photos, and the projects that will change this room.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canWrite ? (
            <Button type="button" className="h-9 gap-1.5 px-3.5" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" aria-hidden />
              Edit room
            </Button>
          ) : null}
          {canWrite ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3 text-destructive hover:text-destructive"
              onClick={() => {
                setError("");
                setArchiveOpen(true);
              }}
            >
              <Archive className="size-4" aria-hidden />
              Archive
            </Button>
          ) : null}
        </div>
      </header>

      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <PaintCard room={room} />
        </div>
        {room.notes ? (
          <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10" aria-label="Room notes">
            <h2 className="font-heading text-lg font-semibold text-foreground">Notes</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted-foreground">{room.notes}</p>
          </section>
        ) : null}
      </div>

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <RoomChangeBoard
          roomId={room.id}
          propertySlug={propertySlug}
          initialChanges={changes}
          projectOptions={allProjectOptions}
          canWrite={canWrite}
        />
      </section>

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <AttachmentGallery
          propertyId={propertyId}
          entityType="room"
          entityId={room.id}
          initialAttachments={inspirationAttachments}
          canWrite={canWrite}
          kinds={INSPIRATION_KINDS}
          defaultKind="inspiration"
          heading="Inspiration"
          description="Pins and ideas for what this room could become."
          emptyText="No inspiration pinned yet"
          emptyHint="Add photos of moods, colours, and layouts you want to remember."
        />
      </section>

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <AttachmentGallery
          propertyId={propertyId}
          entityType="room"
          entityId={room.id}
          initialAttachments={otherAttachments}
          canWrite={canWrite}
          kinds={OTHER_KINDS}
          defaultKind="photo"
          heading="Photos &amp; files"
          description="Pictures of the room as it is today, and any paperwork that belongs with it."
          emptyText="No photos or files yet"
          emptyHint="Photos, receipts, and reference files attached here will appear in this gallery."
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10" aria-label="Projects for this room">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold text-foreground">
              <FolderKanban className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
              Projects for this room
            </h2>
            <p className="text-sm text-muted-foreground">
              The work that will make the ideas real.
            </p>
          </div>

          {canWrite ? (
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <div className="min-w-[12rem] flex-1">
                <Select
                  items={projectSelectItems}
                  value={selectedProject}
                  onValueChange={(value) => {
                    if (typeof value === "string") setSelectedProject(value);
                  }}
                >
                  <SelectTrigger className="h-9 w-full" aria-label="Choose a project to link">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {projectSelectItems.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5 px-3"
                disabled={pending || selectedProject === NONE_VALUE || availableProjects.length === 0}
                onClick={() => void linkProject()}
              >
                <Plus aria-hidden />
                Link project
              </Button>
            </div>
          ) : null}

          {linkedProjects.length === 0 ? (
            <p className="mt-4 rounded-[0.75rem] bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              No projects are linked to this room yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border/70">
              {linkedProjects.map((project) => (
                <li key={project.projectId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <Link
                      href={`/p/${propertySlug}/projects/${project.projectId}`}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary"
                    >
                      {project.projectName}
                      <ExternalLink className="size-3.5" aria-hidden />
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant={projectStatusBadgeVariant(project.projectStatus)}>
                        {projectStatusLabel(project.projectStatus)}
                      </Badge>
                      <Badge variant={projectPriorityBadgeVariant(project.projectPriority)}>
                        {projectPriorityLabel(project.projectPriority)}
                      </Badge>
                      {project.targetDate ? (
                        <span className="text-xs text-muted-foreground">
                          Target {formatDate(project.targetDate)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={`Unlink ${project.projectName}`}
                      disabled={pending}
                      onClick={() => void unlinkProject(project)}
                    >
                      <Unlink aria-hidden />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10" aria-label="Inventory items in this room">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold text-foreground">
              <Package className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
              Items in this room
            </h2>
            <p className="text-sm text-muted-foreground">
              Inventory items whose room is set to {room.name}.
            </p>
          </div>
          {items.length === 0 ? (
            <p className="mt-4 rounded-[0.75rem] bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              No inventory items are assigned to this room yet. Pick this room on an item to show it
              here.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border/70">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <Link
                      href={`/p/${propertySlug}/inventory/items/${item.id}`}
                      className="text-sm font-medium text-foreground hover:text-primary"
                    >
                      {item.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.assetTag ? `${item.assetTag} · ` : ""}
                      {itemConditionLabel(item.condition)}
                    </p>
                  </div>
                  <Badge variant={itemStatusBadgeVariant(item.status)}>{itemStatusLabel(item.status)}</Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <Link
              href={`/p/${propertySlug}/inventory`}
              className={buttonVariants({ variant: "outline", size: "sm", className: "h-8 gap-1.5" })}
            >
              <Armchair aria-hidden />
              Open inventory
            </Link>
          </div>
        </section>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {room.name}</DialogTitle>
            <DialogDescription>
              Update the room details, paint, and notes. Changes are recorded in the property history.
            </DialogDescription>
          </DialogHeader>
          <RoomForm
            mode="edit"
            propertyId={propertyId}
            propertySlug={propertySlug}
            room={roomFormValue}
            onCancel={() => setEditOpen(false)}
            onSaved={() => {
              setEditOpen(false);
              setNotice("Room details saved.");
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {room.name}?</DialogTitle>
            <DialogDescription>
              It leaves your room catalog but stays saved, along with its photos and ideas. You can
              bring it back later if you change your mind.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-9 px-3" onClick={() => setArchiveOpen(false)}>
              Keep room
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={() => void archiveRoom()}
            >
              {pending ? "Archiving..." : "Archive room"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
