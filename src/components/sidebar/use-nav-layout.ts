"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import {
  DEFAULT_NAV_LAYOUT,
  describeMove,
  hide as hideItem,
  isDefaultLayout,
  move as moveItem,
  normalizeNavLayout,
  pin as pinItem,
  show as showItem,
  unpin as unpinItem,
  type NavLayout,
  type NavSection,
} from "@/lib/nav-layout";
import { LayoutSaver, SAVE_FAILED_MESSAGE } from "@/lib/nav-layout-saver";
import { navItemById } from "@/components/nav";

export interface NavLayoutController {
  layout: NavLayout;
  /** Polite live-region text describing the last change. */
  announcement: string;
  isDefault: boolean;
  pin: (id: string) => void;
  unpin: (id: string) => void;
  hide: (id: string) => void;
  show: (id: string) => void;
  move: (id: string, section: NavSection, index: number) => void;
  reset: () => void;
  /** Undo the last reset, restoring the previous layout. */
  undoReset: () => void;
}

async function saveLayout(layout: NavLayout): Promise<void> {
  const response = await fetch("/api/v1/account/sidebar", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(layout),
  });
  if (!response.ok) throw new Error("save failed");
}

async function deleteLayout(): Promise<void> {
  const response = await fetch("/api/v1/account/sidebar", { method: "DELETE" });
  if (!response.ok) throw new Error("reset failed");
}

/**
 * Sidebar layout state with optimistic saving. Changes apply immediately; one
 * request is in flight at a time and only the latest pending layout is sent
 * afterwards. A failed save restores the last saved layout.
 */
export function useNavLayout(initialLayout: NavLayout): NavLayoutController {
  const [layout, setLayout] = useState<NavLayout>(() =>
    normalizeNavLayout(initialLayout),
  );
  const [announcement, setAnnouncement] = useState("");
  const lastReset = useRef<NavLayout | null>(null);

  const [saver] = useState(
    () =>
      new LayoutSaver(normalizeNavLayout(initialLayout), {
        save: saveLayout,
        remove: deleteLayout,
        // The saver only reports a failure that still applies to what is on
        // screen, so the last saved layout is the one to fall back to.
        onFailure: (message, _failedLayout, lastSaved) => {
          setLayout(lastSaved);
          toast.error(message);
        },
      }),
  );

  const apply = useCallback(
    (next: NavLayout, message: string) => {
      setLayout(next);
      setAnnouncement(message);
      saver.queue(next);
    },
    [saver],
  );

  const pin = useCallback(
    (id: string) => {
      apply(pinItem(layout, id), `${labelFor(id)} pinned.`);
    },
    [apply, layout],
  );

  const unpin = useCallback(
    (id: string) => {
      apply(unpinItem(layout, id), `${labelFor(id)} unpinned.`);
    },
    [apply, layout],
  );

  const hide = useCallback(
    (id: string) => {
      apply(hideItem(layout, id), `${labelFor(id)} hidden. It's under More.`);
    },
    [apply, layout],
  );

  const show = useCallback(
    (id: string) => {
      apply(showItem(layout, id), `${labelFor(id)} shown in the sidebar.`);
    },
    [apply, layout],
  );

  const move = useCallback(
    (id: string, section: NavSection, index: number) => {
      const next = moveItem(layout, id, section, index);
      apply(next, describeMove(layout, next, id, section, labelFor(id)));
    },
    [apply, layout],
  );

  const undoReset = useCallback(() => {
    if (!lastReset.current) return;
    const previous = lastReset.current;
    lastReset.current = null;
    apply(previous, "Sidebar restored.");
  }, [apply]);

  const reset = useCallback(() => {
    const previous = layout;
    const defaultLayout = { ...DEFAULT_NAV_LAYOUT };
    lastReset.current = previous;
    setLayout(defaultLayout);
    setAnnouncement("Sidebar reset.");
    // The delete has to be the last write, so any queued change is dropped and
    // the delete waits for the save that is already in flight.
    saver.discard();
    void (async () => {
      const ok = await saver.reset();
      if (!ok) {
        lastReset.current = null;
        setLayout(previous);
        toast.error(SAVE_FAILED_MESSAGE);
        return;
      }
      toast.success("Sidebar reset", {
        action: {
          label: "Undo",
          onClick: () => {
            lastReset.current = null;
            apply(previous, "Sidebar restored.");
          },
        },
      });
    })();
  }, [apply, layout, saver]);

  return {
    layout,
    announcement,
    isDefault: isDefaultLayout(layout),
    pin,
    unpin,
    hide,
    show,
    move,
    reset,
    undoReset,
  };
}

function labelFor(id: string): string {
  return navItemById(id)?.label ?? id;
}
