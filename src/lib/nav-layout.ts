/**
 * Sidebar layout state: which Household items are pinned, their order, and
 * which are hidden under More.
 *
 * Pure module: no React, no server imports. The same shape is stored in the
 * `user_nav_layouts` table, so keep the field names stable.
 */

export interface NavLayout {
  version: 1;
  /** Ids in display order. */
  pinned: string[];
  /** Every unpinned id, visible or hidden, in display order. */
  order: string[];
  /** Subset of `order`. */
  hidden: string[];
}

/** Stable ids for the customizable Household items, in default order. */
export const NAV_ITEM_IDS = [
  "overview",
  "inventory",
  "projects",
  "rooms",
  "pets",
  "sitting-instructions",
  "metrics",
  "datasets",
  "booklets",
] as const;

export type NavItemId = (typeof NAV_ITEM_IDS)[number];

export const DEFAULT_NAV_LAYOUT: NavLayout = {
  version: 1,
  pinned: [],
  order: [...NAV_ITEM_IDS],
  hidden: [],
};

export type NavSection = "pinned" | "household" | "more";

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

/**
 * Cleans an untrusted layout: drops unknown ids and duplicates, resolves
 * pinned-vs-hidden conflicts in favour of pinned, and inserts known ids that
 * are missing so newly shipped items appear for existing users.
 */
export function normalizeNavLayout(input: unknown, knownIds: readonly string[] = NAV_ITEM_IDS): NavLayout {
  if (typeof input !== "object" || input === null) return { ...DEFAULT_NAV_LAYOUT };
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1) return { ...DEFAULT_NAV_LAYOUT };
  if (!Array.isArray(raw.pinned) || !Array.isArray(raw.order) || !Array.isArray(raw.hidden)) {
    return { ...DEFAULT_NAV_LAYOUT };
  }

  const known = new Set(knownIds);
  const pinned = unique(stringArray(raw.pinned).filter((id) => known.has(id)));
  const pinnedSet = new Set(pinned);

  const order = unique(stringArray(raw.order).filter((id) => known.has(id) && !pinnedSet.has(id)));
  const orderSet = new Set(order);

  // Pinned wins over hidden; hidden entries must also live in order.
  const hidden = unique(stringArray(raw.hidden).filter((id) => orderSet.has(id) && !pinnedSet.has(id)));

  // Insert known ids that are in neither pinned nor order, after the nearest
  // preceding default-order id that is already present.
  const result = [...order];
  for (const id of knownIds) {
    if (pinnedSet.has(id) || result.includes(id)) continue;
    let insertAt = 0;
    for (let index = knownIds.indexOf(id) - 1; index >= 0; index -= 1) {
      const preceding = knownIds[index];
      if (preceding === undefined) continue;
      const position = result.indexOf(preceding);
      if (position !== -1) {
        insertAt = position + 1;
        break;
      }
    }
    result.splice(insertAt, 0, id);
  }

  return { version: 1, pinned, order: result, hidden };
}

function clampIndex(index: number, length: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.trunc(index), 0), Math.max(length, 0));
}

/** Pins an item: it leaves the Household section and joins the top of the sidebar. */
export function pin(layout: NavLayout, id: string): NavLayout {
  if (layout.pinned.includes(id)) return layout;
  return {
    version: 1,
    pinned: [...layout.pinned, id],
    order: layout.order.filter((entry) => entry !== id),
    hidden: layout.hidden.filter((entry) => entry !== id),
  };
}

/** Unpins an item: it returns to the top of the Household section, visible. */
export function unpin(layout: NavLayout, id: string): NavLayout {
  if (!layout.pinned.includes(id)) return layout;
  return {
    version: 1,
    pinned: layout.pinned.filter((entry) => entry !== id),
    order: [id, ...layout.order.filter((entry) => entry !== id)],
    hidden: layout.hidden.filter((entry) => entry !== id),
  };
}

/** Hides an item under More. Pinned items are unpinned first. */
export function hide(layout: NavLayout, id: string): NavLayout {
  const base = layout.pinned.includes(id) ? unpin(layout, id) : layout;
  if (base.hidden.includes(id)) return base;
  return {
    version: 1,
    pinned: base.pinned,
    order: base.order,
    hidden: [...base.hidden, id],
  };
}

/** Shows a hidden item again, in its old place. */
export function show(layout: NavLayout, id: string): NavLayout {
  if (!layout.hidden.includes(id)) return layout;
  return {
    version: 1,
    pinned: layout.pinned,
    order: layout.order,
    hidden: layout.hidden.filter((entry) => entry !== id),
  };
}

/**
 * Moves an item inside or between the Pinned, Household, and More sections.
 * `index` counts only the items of the target section.
 */
export function move(layout: NavLayout, id: string, section: NavSection, index: number): NavLayout {
  if (section === "pinned") {
    const without = layout.pinned.includes(id)
      ? layout
      : { ...layout, order: layout.order.filter((entry) => entry !== id), hidden: layout.hidden.filter((entry) => entry !== id) };
    const pinned = without.pinned.filter((entry) => entry !== id);
    pinned.splice(clampIndex(index, pinned.length), 0, id);
    return {
      version: 1,
      pinned,
      order: without.order.filter((entry) => entry !== id),
      hidden: without.hidden.filter((entry) => entry !== id),
    };
  }

  if (section === "more") {
    const base = hide(layout, id);
    const order = base.order.filter((entry) => entry !== id);
    const hiddenOrder = order.filter((entry) => base.hidden.includes(entry));
    const target = clampIndex(index, hiddenOrder.length);
    const anchor = hiddenOrder[target];
    if (anchor) {
      order.splice(order.indexOf(anchor), 0, id);
    } else {
      order.push(id);
    }
    return { version: 1, pinned: base.pinned, order, hidden: base.hidden };
  }

  // Household: the item becomes visible and takes the requested place among
  // the visible items. A pinned item is unpinned on the way.
  const base = layout.pinned.includes(id)
    ? show(unpin(layout, id), id)
    : show(layout, id);
  const order = base.order.filter((entry) => entry !== id);
  const visible = order.filter((entry) => !base.hidden.includes(entry));
  const target = clampIndex(index, visible.length);
  const anchor = visible[target];
  if (anchor) {
    order.splice(order.indexOf(anchor), 0, id);
  } else {
    order.push(id);
  }
  return { version: 1, pinned: base.pinned, order, hidden: base.hidden };
}

/**
 * The index a keyboard reorder (Alt+ArrowUp / Alt+ArrowDown) moves an item to,
 * or null when the move is not allowed (already at the edge, or in the More
 * section, which is not reorderable).
 */
export function reorderIndex(
  index: number,
  total: number,
  direction: "up" | "down",
): number | null {
  const next = direction === "up" ? index - 1 : index + 1;
  if (next < 0 || next >= total) return null;
  return next;
}

/** The visible Household items, in display order. */
export function householdItems(layout: NavLayout): string[] {
  return layout.order.filter((id) => !layout.hidden.includes(id));
}

/** The items of one section, in display order. */
export function sectionItems(layout: NavLayout, section: NavSection): string[] {
  if (section === "pinned") return [...layout.pinned];
  if (section === "more") return layout.order.filter((id) => layout.hidden.includes(id));
  return householdItems(layout);
}

/**
 * The live-region text for a move: which direction it went and where it
 * landed. Section changes are reported without a direction.
 */
export function describeMove(
  before: NavLayout,
  after: NavLayout,
  id: string,
  section: NavSection,
  label: string,
): string {
  const from = sectionItems(before, section);
  const to = sectionItems(after, section);
  const position = to.indexOf(id);
  if (position === -1) return `${label} moved.`;
  const total = to.length;
  const fromIndex = from.indexOf(id);
  const direction =
    fromIndex === -1 ? "" : position < fromIndex ? " up" : position > fromIndex ? " down" : "";
  return `${label} moved${direction}, position ${position + 1} of ${total}.`;
}

/** The hidden items under More, in display order. */
export function moreItems(layout: NavLayout): string[] {
  return layout.order.filter((id) => layout.hidden.includes(id));
}

/** True when the layout matches the default exactly. */
export function isDefaultLayout(layout: NavLayout): boolean {
  return (
    layout.pinned.length === 0 &&
    layout.hidden.length === 0 &&
    layout.order.length === NAV_ITEM_IDS.length &&
    NAV_ITEM_IDS.every((id, index) => layout.order[index] === id)
  );
}
