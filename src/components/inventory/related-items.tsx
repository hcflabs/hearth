"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Box, Link2, Plus, X } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ITEM_RELATION_OPTIONS, relationBadgeVariant, relationLabel, relationPhrase } from "@/lib/loans";

export interface RelatedItemOption {
  id: string;
  name: string;
  assetTag?: string | null;
}

export interface RelatedItemLinkRow {
  id: string;
  relation: string;
  notes: string | null;
  direction: "outgoing" | "incoming";
  otherItemId: string;
  otherItemName: string;
  otherItemAssetTag: string | null;
}

interface RelatedItemsProps {
  propertySlug: string;
  itemId: string;
  itemName: string;
  container: RelatedItemOption | null;
  childItems: RelatedItemOption[];
  links: RelatedItemLinkRow[];
  itemOptions: RelatedItemOption[];
  canWrite: boolean;
}

export function RelatedItems({
  propertySlug,
  itemId,
  itemName,
  container,
  childItems,
  links,
  itemOptions,
  canWrite,
}: RelatedItemsProps) {
  const router = useRouter();
  const [containerOpen, setContainerOpen] = useState(false);
  const [selectedContainer, setSelectedContainer] = useState(container?.id ?? "");
  const [linkOpen, setLinkOpen] = useState(false);
  const [relatedItemId, setRelatedItemId] = useState("");
  const [relation, setRelation] = useState("related");
  const [linkNotes, setLinkNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const availableForContainer = itemOptions.filter((option) => option.id !== itemId);
  const availableForLink = itemOptions.filter((option) => option.id !== itemId);

  async function saveContainer(parentItemId: string | null) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentItemId }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setContainerOpen(false);
      setNotice(parentItemId ? "Container updated" : "Removed from its container");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function submitLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!relatedItemId) {
      setError("Choose an item to link.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/v1/items/${itemId}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          relatedItemId,
          relation,
          notes: linkNotes.trim() ? linkNotes.trim() : null,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setLinkOpen(false);
      setRelatedItemId("");
      setRelation("related");
      setLinkNotes("");
      setNotice("Link added");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function removeLink(linkId: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/items/${itemId}/links?linkId=${linkId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't remove the link. Try again.");
        return;
      }
      setNotice("Link removed");
      router.refresh();
    } catch {
      setError("That didn't remove the link. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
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

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <Box className="size-4" aria-hidden />
              </span>
              <h2 className="font-heading text-lg font-semibold text-foreground">
                Stored inside
              </h2>
            </div>
            {container ? (
              <p className="mt-3 text-sm text-muted-foreground">
                This item lives inside{" "}
                <Link
                  href={`/p/${propertySlug}/inventory/items/${container.id}`}
                  className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                >
                  {container.name}
                </Link>
                {container.assetTag ? ` (${container.assetTag})` : ""}.
              </p>
            ) : (
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                {itemName} isn&apos;t stored inside another item. Pick a container or kit if it
                belongs inside one.
              </p>
            )}
          </div>
          {canWrite ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5 px-3"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setSelectedContainer(container?.id ?? "");
                  setContainerOpen(true);
                }}
              >
                <Box className="size-4" aria-hidden />
                {container ? "Change container" : "Choose container"}
              </Button>
              {container ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 px-3"
                  disabled={pending}
                  onClick={() => void saveContainer(null)}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {childItems.length > 0 ? (
          <div className="mt-5 border-t border-border/70 pt-4">
            <h3 className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Stored here
            </h3>
            <ul className="mt-2 space-y-1.5">
              {childItems.map((child) => (
                <li key={child.id} className="flex items-center justify-between gap-3 text-sm">
                  <Link
                    href={`/p/${propertySlug}/inventory/items/${child.id}`}
                    className="text-primary underline underline-offset-4 hover:text-primary/80"
                  >
                    {child.name}
                  </Link>
                  {child.assetTag ? (
                    <span className="text-xs text-muted-foreground">{child.assetTag}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold text-foreground">Linked items</h2>
            <p className="text-sm text-muted-foreground">
              Typed links to accessories, components, spares, and other related things.
            </p>
          </div>
          {canWrite ? (
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 px-3"
              onClick={() => {
                setError("");
                setNotice("");
                setRelatedItemId("");
                setRelation("related");
                setLinkNotes("");
                setLinkOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden />
              Link an item
            </Button>
          ) : null}
        </div>

        {links.length === 0 ? (
          <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Link2 className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <h3 className="mt-4 font-heading text-lg font-semibold text-foreground">
              No linked items yet
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              Connect this item to its accessories, spare parts, or anything else that belongs with
              it so the whole set stays easy to find.
            </p>
            {canWrite ? (
              <Button
                type="button"
                className="mt-5 h-9 gap-1.5 px-4"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setRelatedItemId("");
                  setRelation("related");
                  setLinkNotes("");
                  setLinkOpen(true);
                }}
              >
                <Plus className="size-4" aria-hidden />
                Add a link
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="space-y-2">
            {links.map((link) => (
              <li
                key={link.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={relationBadgeVariant(link.relation)}>
                      {relationLabel(link.relation)}
                    </Badge>
                    {link.direction === "outgoing" ? (
                      <span className="text-sm text-muted-foreground">
                        This item is {relationPhrase(link.relation)}{" "}
                        <Link
                          href={`/p/${propertySlug}/inventory/items/${link.otherItemId}`}
                          className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                        >
                          {link.otherItemName}
                        </Link>
                      </span>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        <Link
                          href={`/p/${propertySlug}/inventory/items/${link.otherItemId}`}
                          className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                        >
                          {link.otherItemName}
                        </Link>{" "}
                        is {relationPhrase(link.relation)} this item
                      </span>
                    )}
                  </div>
                  {link.otherItemAssetTag ? (
                    <p className="text-xs text-muted-foreground">{link.otherItemAssetTag}</p>
                  ) : null}
                  {link.notes ? (
                    <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{link.notes}</p>
                  ) : null}
                </div>
                {canWrite ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="size-8 p-0 text-muted-foreground hover:text-foreground"
                    aria-label={`Remove link to ${link.otherItemName}`}
                    title="Remove link"
                    disabled={pending}
                    onClick={() => void removeLink(link.id)}
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={containerOpen} onOpenChange={setContainerOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Choose a container</DialogTitle>
            <DialogDescription>
              Pick the item or kit that {itemName} is stored inside. We&apos;ll make sure the
              hierarchy stays a loop-free tree.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="related-container">Container item</Label>
              <select
                id="related-container"
                value={selectedContainer}
                className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
                onChange={(event) => setSelectedContainer(event.target.value)}
              >
                <option value="">No container</option>
                {availableForContainer.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                    {option.assetTag ? ` · ${option.assetTag}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-3"
                onClick={() => setContainerOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="h-9 px-4"
                disabled={pending}
                onClick={() => void saveContainer(selectedContainer || null)}
              >
                {pending ? "Saving..." : "Save container"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Link an item</DialogTitle>
            <DialogDescription>
              Connect {itemName} to another item at this property and say how they&apos;re related.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitLink}>
            {error ? (
              <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="link-related-item">Related item</Label>
              <select
                id="link-related-item"
                value={relatedItemId}
                className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
                onChange={(event) => setRelatedItemId(event.target.value)}
                required
              >
                <option value="">Choose an item</option>
                {availableForLink.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                    {option.assetTag ? ` · ${option.assetTag}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="link-relation">Relationship</Label>
              <select
                id="link-relation"
                value={relation}
                className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
                onChange={(event) => setRelation(event.target.value)}
              >
                {ITEM_RELATION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                For example, “Accessory of” when this item is an accessory for the one you pick.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="link-notes">Notes</Label>
              <Textarea
                id="link-notes"
                value={linkNotes}
                rows={3}
                placeholder="Optional — why they belong together."
                onChange={(event) => setLinkNotes(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-3"
                onClick={() => setLinkOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="h-9 px-4" disabled={pending}>
                {pending ? "Saving..." : "Add link"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
