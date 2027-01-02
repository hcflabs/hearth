"use client";

import { useId, useRef, useState, type RefObject } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarItem, InsertionLine } from "@/components/sidebar/sidebar-item";
import type { NavLayoutController } from "@/components/sidebar/use-nav-layout";
import type { NavItem } from "@/components/nav";

export interface SidebarMoreProps {
  items: NavItem[];
  pathname: string;
  controller: NavLayoutController;
  onNavigate: () => void;
  /** Id of the element that describes the keyboard reorder shortcut. */
  hintId?: string;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  /** Abandons a drag without moving the item. */
  onDragCancel?: () => void;
  draggingId?: string | null;
  /** Ids of items that are currently hidden. */
  hiddenIds: string[];
  buttonRef?: RefObject<HTMLButtonElement | null>;
  notifyAction?: (kind: "item" | "more", id: string) => void;
  /** Where a dragged row would land in the More section, if anywhere. */
  dropIndex?: number | null;
}

/**
 * Disclosure for the items hidden under More. It opens automatically when the
 * current page is one of the hidden items.
 */
export function SidebarMore({
  items,
  pathname,
  controller,
  onNavigate,
  hintId,
  onDragStart,
  onDragEnd,
  onDragCancel,
  draggingId,
  hiddenIds,
  buttonRef,
  notifyAction,
  dropIndex = null,
}: SidebarMoreProps) {
  const [open, setOpen] = useState(false);
  const fallbackRef = useRef<HTMLButtonElement>(null);
  // The desktop sidebar and the mobile sheet both render this component, so
  // the disclosure's ids have to be unique per instance.
  const instanceId = useId();
  const listId = `sidebar-more-${instanceId}`;

  const currentIsHidden = items.some(
    (item) => item.id && hiddenIds.includes(item.id) && isCurrent(pathname, item.href),
  );

  // The disclosure opens itself when the current page is one of the hidden
  // items, so the page you are on is never out of sight.
  const expanded = open || currentIsHidden;

  if (items.length === 0) return null;

  return (
    <div className="space-y-1" data-nav-drop-section="more">
      <button
        ref={buttonRef ?? fallbackRef}
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-9 w-full items-center gap-1.5 rounded-[0.625rem] px-3 py-1.5 text-sm font-medium text-muted-foreground motion-safe:transition-colors motion-safe:duration-150 hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn(
            "size-3.5 motion-safe:transition-transform motion-safe:duration-150",
            expanded && "rotate-90",
          )}
          strokeWidth={1.5}
          aria-hidden
        />
        <span>More ({items.length})</span>
      </button>

      {expanded ? (
        <ul id={listId} aria-label="More" className="space-y-1">
          {items.map((item, index) => (
            <li key={item.id ?? item.href}>
              {dropIndex === index ? <InsertionLine /> : null}
              <SidebarItem
                item={item}
                section="more"
                index={index}
                total={items.length}
                pathname={pathname}
                controller={controller}
                onNavigate={onNavigate}
                hintId={hintId}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragCancel={onDragCancel}
                dragging={draggingId === item.id}
                notifyAction={notifyAction}
                hidden
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
