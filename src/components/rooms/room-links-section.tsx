"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink, Link2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createRoomProjectLink,
  deleteRoomProjectLink,
  describeRoomsError,
  listPropertyProjects,
  RoomsApiError,
} from "@/lib/rooms-ui/api";
import type { ProjectOption, RoomProjectLinkView } from "@/lib/rooms-ui/types";
import { parseIssues, projectLinkFormSchema, type IssueMap } from "@/lib/rooms-ui/validation";
import { projectStatusBadgeVariant, projectStatusLabel } from "@/lib/projects";
import {
  ConfirmDialog,
  FieldError,
  FormAlert,
  RoomSectionCard,
  SectionEmpty,
} from "./ui";

const MODE_OPTIONS = [
  { value: "internal", label: "Project at this house" },
  { value: "external", label: "External web link" },
] as const;

type LinkMode = (typeof MODE_OPTIONS)[number]["value"];

function AddLinkDialog({
  open,
  onOpenChange,
  roomId,
  propertyId,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  propertyId: string;
  onAdded: () => void;
}) {
  const [mode, setMode] = useState<LinkMode>("internal");
  const [projects, setProjects] = useState<ProjectOption[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState("");
  const [projectsReload, setProjectsReload] = useState(0);
  const [projectId, setProjectId] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  useEffect(() => {
    if (!open || mode !== "internal" || projects !== null) return;
    let cancelled = false;
    async function load() {
      setProjectsLoading(true);
      setProjectsError("");
      try {
        const options = await listPropertyProjects(propertyId);
        if (!cancelled) setProjects(options);
      } catch (caught) {
        if (!cancelled) setProjectsError(describeRoomsError(caught));
      } finally {
        if (!cancelled) setProjectsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, mode, projects, propertyId, projectsReload]);

  const projectItems = useMemo(
    () => (projects ?? []).map((project) => ({ value: project.id, label: project.name })),
    [projects],
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIssues({});
    const parsed = parseIssues(projectLinkFormSchema, { mode, projectId, url, title });
    if (!parsed.data) {
      setIssues(parsed.issues);
      setError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      const payload =
        parsed.data.mode === "internal"
          ? { projectId: parsed.data.projectId }
          : {
              url: parsed.data.url,
              title: parsed.data.title.trim() ? parsed.data.title.trim() : null,
            };
      await createRoomProjectLink(roomId, payload);
      onOpenChange(false);
      onAdded();
    } catch (caught) {
      setError(describeRoomsError(caught));
      if (caught instanceof RoomsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Attach a project link</DialogTitle>
          <DialogDescription>
            Point at a project at this house, or save a web link you&apos;re drawing from.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={error} />
          <div>
            <Label htmlFor="link-mode">Link type</Label>
            <Select
              items={[...MODE_OPTIONS]}
              value={mode}
              onValueChange={(value) => {
                if (typeof value === "string") {
                  setMode(value as LinkMode);
                  setIssues({});
                }
              }}
            >
              <SelectTrigger id="link-mode" className="mt-1.5 h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {mode === "internal" ? (
            <div>
              <Label htmlFor="link-project">Project</Label>
              {projectsLoading ? (
                <p className="mt-1.5 text-sm text-muted-foreground">Loading projects…</p>
              ) : projectsError ? (
                <div className="mt-1.5 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <p>{projectsError}</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 h-7 px-2.5 text-xs"
                    onClick={() => {
                      setProjects(null);
                      setProjectsError("");
                      setProjectsReload((value) => value + 1);
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : projects && projects.length === 0 ? (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  No projects at this house yet. Add one first, or attach an external link instead.
                </p>
              ) : (
                <>
                  <Select
                    items={projectItems}
                    value={projectId}
                    onValueChange={(value) => {
                      if (typeof value === "string") {
                        setProjectId(value);
                        setIssues((current) => ({ ...current, projectId: [] }));
                      }
                    }}
                  >
                    <SelectTrigger
                      id="link-project"
                      className="mt-1.5 h-9 w-full"
                      aria-invalid={Boolean(issues.projectId?.[0])}
                    >
                      <SelectValue placeholder="Choose a project" />
                    </SelectTrigger>
                    <SelectContent>
                      {(projects ?? []).map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          {project.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError message={issues.projectId?.[0]} />
                </>
              )}
            </div>
          ) : (
            <>
              <div>
                <Label htmlFor="link-url">Web link</Label>
                <Input
                  id="link-url"
                  type="url"
                  inputMode="url"
                  value={url}
                  maxLength={2048}
                  placeholder="https://example.com/inspiration"
                  className="mt-1.5 h-9"
                  aria-invalid={Boolean(issues.url?.[0])}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setIssues((current) => ({ ...current, url: [] }));
                  }}
                />
                <FieldError message={issues.url?.[0]} />
              </div>
              <div>
                <Label htmlFor="link-title">Title</Label>
                <Input
                  id="link-title"
                  value={title}
                  maxLength={200}
                  placeholder="Optional — how you'd describe this link"
                  className="mt-1.5 h-9"
                  aria-invalid={Boolean(issues.title?.[0])}
                  onChange={(event) => setTitle(event.target.value)}
                />
                <FieldError message={issues.title?.[0]} />
              </div>
            </>
          )}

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
              {pending ? "Saving..." : "Attach link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function externalHost(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function RoomLinksSection({
  roomId,
  propertyId,
  propertySlug,
  links,
  canWrite,
  onChanged,
}: {
  roomId: string;
  propertyId: string;
  propertySlug: string;
  links: RoomProjectLinkView[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RoomProjectLinkView | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [removeError, setRemoveError] = useState("");

  async function confirmRemove() {
    if (!removeTarget) return;
    setRemovePending(true);
    setRemoveError("");
    try {
      await deleteRoomProjectLink(roomId, removeTarget.id);
      setRemoveTarget(null);
      onChanged();
    } catch (caught) {
      setRemoveError(describeRoomsError(caught));
    } finally {
      setRemovePending(false);
    }
  }

  return (
    <RoomSectionCard
      id="project-links"
      title="Project links"
      description="Projects at this house — or web links — that would bring this room's ideas to life."
      action={
        canWrite ? (
          <Button
            type="button"
            variant="outline"
            className="h-8 gap-1.5 px-3"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="size-3.5" aria-hidden />
            Attach link
          </Button>
        ) : null
      }
    >
      {links.length === 0 ? (
        <SectionEmpty
          icon={<Link2 className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No project links yet"
          description="Link a project at this house or an external page that's inspiring the room."
          action={
            canWrite ? (
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 px-3"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="size-3.5" aria-hidden />
                Attach link
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {links.map((link) => (
            <li
              key={link.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10"
            >
              <div className="min-w-0 flex-1">
                {link.kind === "internal" && link.projectId ? (
                  <Link
                    href={`/p/${propertySlug}/projects/${link.projectId}`}
                    className="group flex flex-wrap items-center gap-2 font-medium text-foreground hover:text-primary"
                  >
                    <span className="truncate">{link.title}</span>
                    {link.projectStatus ? (
                      <Badge variant={projectStatusBadgeVariant(link.projectStatus)}>
                        {projectStatusLabel(link.projectStatus)}
                      </Badge>
                    ) : null}
                    <ArrowRight
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </Link>
                ) : (
                  <a
                    href={link.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex flex-wrap items-center gap-2 font-medium text-foreground hover:text-primary"
                  >
                    <span className="truncate">{link.title}</span>
                    <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  </a>
                )}
                {link.kind === "external" ? (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {externalHost(link.url)}
                  </p>
                ) : null}
              </div>
              {canWrite ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove link ${link.title}`}
                  onClick={() => setRemoveTarget(link)}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canWrite && addOpen ? (
        <AddLinkDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          roomId={roomId}
          propertyId={propertyId}
          onAdded={onChanged}
        />
      ) : null}

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveTarget(null);
            setRemoveError("");
          }
        }}
        title="Remove this link?"
        description={
          removeTarget ? `"${removeTarget.title}" will be detached from this room.` : ""
        }
        confirmLabel="Remove link"
        pending={removePending}
        error={removeError}
        onConfirm={confirmRemove}
      />
    </RoomSectionCard>
  );
}
