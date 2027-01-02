"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { GripVertical, MoreHorizontal, Pin } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NAV_ICONS } from "@/components/nav-icons";
import { isNavActive, navHref, type NavItem } from "@/components/nav";
import type { NavLayoutController } from "@/components/sidebar/use-nav-layout";
import { reorderIndex, type NavSection } from "@/lib/nav-layout";

export interface SidebarItemProps {
  item: NavItem;
  section: NavSection;
  index: number;
  total: number;
  pathname: string;
  controller: NavLayoutController;
  onNavigate: () => void;
  /** Id of the element that describes the keyboard reorder shortcut. */
  hintId?: string;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  /** Abandons a drag without moving the item (Escape, pointercancel). */
  onDragCancel?: () => void;
  dragging?: boolean;
  hidden?: boolean;
  /** Reports an action so the parent can move focus to the right element. */
  notifyAction?: (kind: "item" | "more", id: string) => void;
  /** Fixed destinations (Admin, Settings) have no customization affordances. */
  fixed?: boolean;
}

const DRAG_THRESHOLD_PX = 4;

/**
 * A sidebar row: an ordinary link plus a grip handle and an options menu.
 * Keyboard users reorder with Alt+ArrowUp / Alt+ArrowDown on the link.
 */
export function SidebarItem({
  item,
  section,
  index,
  total,
  pathname,
  controller,
  onNavigate,
  hintId,
  onDragStart,
  onDragEnd,
  onDragCancel,
  dragging = false,
  hidden = false,
  notifyAction,
  fixed = false,
}: SidebarItemProps) {
  const Icon = NAV_ICONS[item.icon];
  const href = navHref(item.href);
  const active = isNavActive(pathname, item.href);
  const [menuOpen, setMenuOpen] = useState(false);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const dragStarted = useRef(false);

  function onKeyDown(event: KeyboardEvent<HTMLAnchorElement>) {
    if (!event.altKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (section === "more") return;
    const next = reorderIndex(index, total, event.key === "ArrowUp" ? "up" : "down");
    if (next === null) return;
    controller.move(item.id ?? "", section, next);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!item.id) return;
    pointerStart.current = { x: event.clientX, y: event.clientY };
    dragStarted.current = false;
    // Capture the pointer so the drag keeps tracking after it leaves the grip.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!pointerStart.current || !item.id || !onDragStart) return;
    if (dragStarted.current) return;
    const dx = event.clientX - pointerStart.current.x;
    const dy = event.clientY - pointerStart.current.y;
    if (Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return;
    dragStarted.current = true;
    onDragStart(item.id);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    pointerStart.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (!dragStarted.current) return;
    dragStarted.current = false;
    event.preventDefault();
    onDragEnd?.();
  }

  function onPointerCancel() {
    pointerStart.current = null;
    if (!dragStarted.current) return;
    dragStarted.current = false;
    onDragCancel?.();
  }

  const id = item.id ?? "";
  const pinned = section === "pinned" && Boolean(id);

  return (
    <div
      className="group/sidebar-item relative"
      data-nav-row={fixed ? undefined : id}
      data-nav-section={fixed ? undefined : section}
      data-nav-index={fixed ? undefined : index}
      onContextMenu={(event) => {
        if (!id) return;
        // Right-click (and Shift+F10 / the Menu key) opens the same menu.
        event.preventDefault();
        setMenuOpen(true);
      }}
    >
      <div
        className={cn(
          "relative flex items-center gap-2.5 rounded-[0.625rem] pr-2 motion-safe:transition-colors motion-safe:duration-150",
          dragging && "motion-safe:opacity-60",
          hidden && "pl-6",
          "focus-within:bg-accent/50",
        )}
      >
        {active ? (
          <span
            aria-hidden
            className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary"
          />
        ) : null}

        <Link
          href={href}
          onClick={onNavigate}
          onKeyDown={onKeyDown}
          aria-current={active ? "page" : undefined}
          aria-describedby={id ? hintId : undefined}
          className={cn(
            "flex min-h-10 flex-1 items-center gap-2.5 rounded-[0.625rem] px-3 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring",
            active
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
            hidden && "text-muted-foreground hover:bg-transparent",
          )}
        >
          <span className="relative flex size-4 shrink-0 items-center justify-center">
            <Icon
              className={cn(
                "size-4",
                !fixed && "pointer-fine:group-hover/sidebar-item:hidden",
                !fixed && "pointer-fine:group-focus-within/sidebar-item:hidden",
              )}
              strokeWidth={1.5}
              aria-hidden
            />
          </span>
          <span className="truncate">{item.label}</span>
        </Link>

        {pinned ? (
          <Pin
            className={cn(
              "mr-10 size-3 shrink-0 fill-current text-muted-foreground",
              "pointer-fine:group-hover/sidebar-item:hidden",
              "pointer-fine:group-focus-within/sidebar-item:hidden",
            )}
            strokeWidth={1.5}
            aria-hidden
          />
        ) : null}

        {id ? (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger
              aria-label={`Options for ${item.label}`}
              className={cn(
                "pointer-events-none absolute right-1.5 flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-0 motion-safe:transition-opacity motion-safe:duration-150 hover:bg-accent hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                "pointer-coarse:pointer-events-auto pointer-coarse:size-10 pointer-coarse:opacity-100",
                "group-hover/sidebar-item:pointer-events-auto group-hover/sidebar-item:opacity-100",
                "group-focus-within/sidebar-item:pointer-events-auto group-focus-within/sidebar-item:opacity-100",
                menuOpen && "pointer-events-auto opacity-100",
              )}
            >
              <MoreHorizontal className="size-4" strokeWidth={1.5} aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {section === "pinned" ? (
                <DropdownMenuItem
                  onClick={() => {
                    controller.unpin(id);
                    notifyAction?.("item", id);
                  }}
                >
                  Unpin
                </DropdownMenuItem>
              ) : null}
              {section === "household" ? (
                <DropdownMenuItem
                  onClick={() => {
                    controller.pin(id);
                    notifyAction?.("item", id);
                  }}
                >
                  Pin to top
                </DropdownMenuItem>
              ) : null}
              {section === "more" ? (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      controller.show(id);
                      notifyAction?.("item", id);
                    }}
                  >
                    Show in sidebar
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      controller.pin(id);
                      notifyAction?.("item", id);
                    }}
                  >
                    Pin to top
                  </DropdownMenuItem>
                </>
              ) : null}
              {section !== "more" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={index <= 0}
                    onClick={() => {
                      controller.move(id, section, index - 1);
                      notifyAction?.("item", id);
                    }}
                  >
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index >= total - 1}
                    onClick={() => {
                      controller.move(id, section, index + 1);
                      notifyAction?.("item", id);
                    }}
                  >
                    Move down
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      controller.hide(id);
                      notifyAction?.("more", id);
                    }}
                  >
                    Hide
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {id ? (
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            data-nav-grip
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onClick={(event) => event.preventDefault()}
            className={cn(
              "pointer-events-none absolute top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground opacity-0 motion-safe:transition-opacity motion-safe:duration-150",
              "pointer-fine:left-3",
              "pointer-fine:group-hover/sidebar-item:pointer-events-auto pointer-fine:group-hover/sidebar-item:opacity-100",
              "pointer-fine:group-focus-within/sidebar-item:pointer-events-auto pointer-fine:group-focus-within/sidebar-item:opacity-100",
              "pointer-coarse:right-12 pointer-coarse:size-10 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
            )}
            style={{ touchAction: "none" }}
          >
            <GripVertical className="size-4" strokeWidth={1.5} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Screen-reader-only instructions shared by every customizable row. */
export function SidebarReorderHint({ id }: { id: string }) {
  return (
    <p id={id} className="sr-only">
      Alt plus up or down arrows to reorder.
    </p>
  );
}

/** The 2px line that shows where a dragged row will land. */
export function InsertionLine() {
  return (
    <span
      aria-hidden
      className="my-0.5 block h-0.5 rounded-full bg-primary"
    />
  );
}
