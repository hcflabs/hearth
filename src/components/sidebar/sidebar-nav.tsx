"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarItem, SidebarReorderHint, InsertionLine } from "@/components/sidebar/sidebar-item";
import { SidebarMore } from "@/components/sidebar/sidebar-more";
import { navItemById, type NavItem } from "@/components/nav";
import type { NavLayoutController } from "@/components/sidebar/use-nav-layout";
import type { NavSection } from "@/lib/nav-layout";

export interface SidebarNavProps {
  pathname: string;
  controller: NavLayoutController;
  onNavigate: () => void;
  /** Fixed admin destinations, rendered below the customizable sections. */
  adminItems?: NavItem[];
}

interface DropTarget {
  section: NavSection;
  index: number;
}

type FocusRequest = { kind: "item"; id: string } | { kind: "more" } | null;

/**
 * The customizable sidebar navigation: a Pinned section, the Household
 * section, and a More disclosure for hidden items.
 */
export function SidebarNav({
  pathname,
  controller,
  onNavigate,
  adminItems = [],
}: SidebarNavProps) {
  const { layout } = controller;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const focusTargetRef = useRef<FocusRequest>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  // The desktop sidebar and the mobile sheet both render this component, so
  // every id and every query has to stay scoped to this instance.
  const instanceId = useId();
  const hintId = `${instanceId}-reorder-hint`;
  const rootRef = useRef<HTMLElement>(null);

  const byId = (id: string): NavItem | undefined => navItemById(id);

  const notifyAction = useCallback((kind: "item" | "more", id: string) => {
    focusTargetRef.current = kind === "more" ? { kind: "more" } : { kind: "item", id };
    setFocusToken((token) => token + 1);
  }, []);

  const pinnedItems = layout.pinned
    .map(byId)
    .filter((item): item is NavItem => Boolean(item));
  const household = layout.order
    .filter((id) => !layout.hidden.includes(id))
    .map(byId)
    .filter((item): item is NavItem => Boolean(item));
  const hiddenItems = layout.order
    .filter((id) => layout.hidden.includes(id))
    .map(byId)
    .filter((item): item is NavItem => Boolean(item));

  /**
   * Works out where a dragged row would land: the section under the pointer
   * and the index inside that section, counted by row midpoints so the drop
   * indicator lands where the person is actually pointing.
   */
  const findDropTarget = useCallback(
    (clientX: number, clientY: number, draggingId: string | null): DropTarget | null => {
      const elements = document.elementsFromPoint(clientX, clientY);
      let section: NavSection | undefined;
      for (const element of elements) {
        const row = element.closest?.("[data-nav-row]") as HTMLElement | null;
        if (row?.dataset.navSection) {
          section = row.dataset.navSection as NavSection;
          break;
        }
        const zone = element.closest?.("[data-nav-drop-section]") as HTMLElement | null;
        if (zone?.dataset.navDropSection) {
          section = zone.dataset.navDropSection as NavSection;
          break;
        }
      }
      if (!section) return null;

      const rows = Array.from(
        (rootRef.current ?? document).querySelectorAll<HTMLElement>(
          `[data-nav-row][data-nav-section="${section}"]`,
        ),
      )
        .filter((row) => row.offsetParent !== null)
        .filter((row) => row.dataset.navRow !== draggingId);
      let index = rows.length;
      for (let position = 0; position < rows.length; position += 1) {
        const rect = rows[position]?.getBoundingClientRect();
        if (!rect) continue;
        if (clientY < rect.top + rect.height / 2) {
          index = position;
          break;
        }
      }
      return { section, index };
    },
    [],
  );
  const onDragStart = useCallback((id: string) => {
    setDraggingId(id);
  }, []);

  const onDragCancel = useCallback(() => {
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const onDragEnd = useCallback(() => {
    const target = dropTarget;
    const id = draggingId;
    setDraggingId(null);
    setDropTarget(null);
    if (!id || !target) return;
    controller.move(id, target.section, target.index);
    notifyAction("item", id);
  }, [controller, dropTarget, draggingId, notifyAction]);

  useEffect(() => {
    if (!draggingId) return;
    function onPointerMove(event: PointerEvent) {
      setDropTarget(findDropTarget(event.clientX, event.clientY, draggingId));
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setDraggingId(null);
      setDropTarget(null);
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [draggingId, findDropTarget]);

  useEffect(() => {
    if (focusToken === 0) return;
    const request = focusTargetRef.current;
    if (!request) return;
    if (request.kind === "more") {
      moreButtonRef.current?.focus();
    } else {
      const row = (rootRef.current ?? document).querySelector<HTMLElement>(
        `[data-nav-row="${request.id}"] a`,
      );
      row?.focus();
    }
  }, [focusToken]);

  const renderSection = (
    key: string,
    label: string,
    items: NavItem[],
    section: NavSection,
    options?: "reset",
  ) => {
    if (section === "household" && items.length === 0) {
      return (
        <div key={key}>
          <SectionHeading
            id={`${instanceId}-${key}-heading`}
            label={label}
            options={options}
            controller={controller}
          />
          {pinnedItems.length === 0 ? (
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              Your sidebar is clear. Open More to bring things back.
            </p>
          ) : null}
        </div>
      );
    }

    const visibleItems = items.filter((item) => item.id !== draggingId);

    return (
      <div key={key}>
        <SectionHeading
          id={`${instanceId}-${key}-heading`}
          label={label}
          options={options}
          controller={controller}
        />
        <ul
          aria-labelledby={`${instanceId}-${key}-heading`}
          className="space-y-1"
          data-nav-drop-section={section}
        >
          {items.map((item, index) => {
            // The insertion line goes before the row, so its position counts
            // the rows above it that are still in the section.
            const dropIndex = items
              .slice(0, index)
              .filter((entry) => entry.id !== draggingId).length;
            return (
              <li key={item.id ?? item.href}>
                {dropTarget?.section === section && dropTarget.index === dropIndex ? (
                  <InsertionLine />
                ) : null}
                <SidebarItem
                  item={item}
                  section={section}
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
                />
              </li>
            );
          })}
          {dropTarget?.section === section && dropTarget.index >= visibleItems.length ? (
            <InsertionLine />
          ) : null}
        </ul>
      </div>
    );
  };

  return (
    <nav
      ref={rootRef}
      aria-label="Main"
      className="flex-1 space-y-5 overflow-y-auto px-3 pb-4"
    >
      <SidebarReorderHint id={hintId} />

      {pinnedItems.length > 0 ? (
        renderSection("pinned", "Pinned", pinnedItems, "pinned")
      ) : draggingId ? (
        <div
          data-nav-drop-section="pinned"
          className="rounded-[0.625rem] border border-dashed border-primary/60 px-3 py-2 text-xs text-muted-foreground"
        >
          Drop here to pin
        </div>
      ) : null}

      {renderSection("household", "Household", household, "household", "reset")}

      <SidebarMore
        items={hiddenItems}
        pathname={pathname}
        controller={controller}
        onNavigate={onNavigate}
        hintId={hintId}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        draggingId={draggingId}
        hiddenIds={layout.hidden}
        buttonRef={moreButtonRef}
        notifyAction={notifyAction}
        dropIndex={dropTarget?.section === "more" ? dropTarget.index : null}
      />

      {hiddenItems.length === 0 && draggingId ? (
        <div
          data-nav-drop-section="more"
          className="rounded-[0.625rem] border border-dashed border-primary/60 px-3 py-2 text-xs text-muted-foreground"
        >
          Drop here to hide
        </div>
      ) : null}

      {adminItems.length > 0 ? (
        <div className="border-t border-sidebar-border pt-4">
          <p className="px-3 pb-2 text-[0.65rem] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Admin
          </p>
          <ul aria-label="Admin" className="space-y-1">
            {adminItems.map((item) => (
              <li key={item.href}>
                <SidebarItem
                  item={item}
                  section="pinned"
                  index={0}
                  total={1}
                  pathname={pathname}
                  controller={controller}
                  onNavigate={onNavigate}
                  fixed
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div aria-live="polite" className="sr-only">
        {controller.announcement}
      </div>
    </nav>
  );
}

function SectionHeading({
  id,
  label,
  options,
  controller,
}: {
  id: string;
  label: string;
  options?: "reset";
  controller: NavLayoutController;
}) {
  return (
    <div className="group/section-heading flex items-center justify-between px-3 pb-2">
      <p
        id={id}
        className="text-[0.65rem] font-medium uppercase tracking-[0.18em] text-muted-foreground"
      >
        {label}
      </p>
      {options === "reset" ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Sidebar options"
            className={cn(
              "flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 motion-safe:transition-opacity motion-safe:duration-150 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "group-hover/section-heading:opacity-100",
              "group-focus-within/section-heading:opacity-100",
              "pointer-coarse:opacity-100",
            )}
          >
            <MoreHorizontal className="size-4" strokeWidth={1.5} aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem
              disabled={controller.isDefault}
              onClick={() => controller.reset()}
            >
              Reset sidebar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
