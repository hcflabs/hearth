import { describe, expect, it, vi } from "vitest";
import { LayoutSaver } from "@/lib/nav-layout-saver";
import { DEFAULT_NAV_LAYOUT, type NavLayout } from "@/lib/nav-layout";

function layoutWith(pinned: string[]): NavLayout {
  return {
    version: 1,
    pinned,
    order: DEFAULT_NAV_LAYOUT.order,
    hidden: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("LayoutSaver", () => {
  it("saves a queued layout", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, { save, remove: vi.fn() });
    const next = layoutWith(["inventory"]);
    saver.queue(next);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(next);
    expect(saver.lastSaved).toEqual(next);
  });

  it("sends only the latest layout when changes arrive while a save is in flight", async () => {
    const gate = deferred<void>();
    const save = vi.fn().mockImplementation(() => gate.promise);
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, { save, remove: vi.fn() });

    saver.queue(layoutWith(["inventory"]));
    saver.queue(layoutWith(["projects"]));
    saver.queue(layoutWith(["metrics"]));

    expect(save).toHaveBeenCalledTimes(1);
    gate.resolve();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0].pinned).toEqual(["metrics"]);
  });

  it("reports a failure and keeps the last saved layout", async () => {
    const onFailure = vi.fn();
    const save = vi.fn().mockRejectedValue(new Error("offline"));
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, {
      save,
      remove: vi.fn(),
      onFailure,
    });

    saver.queue(layoutWith(["inventory"]));
    await vi.waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1));
    expect(saver.lastSaved).toEqual(DEFAULT_NAV_LAYOUT);
    // The failed layout and the fallback are handed back so the caller can
    // tell whether the failure still applies to what it is showing.
    expect(onFailure.mock.calls[0]?.[1]).toEqual(layoutWith(["inventory"]));
    expect(onFailure.mock.calls[0]?.[2]).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("does not report a failure that a newer layout has superseded", async () => {
    const onFailure = vi.fn();
    const gate = deferred<void>();
    const save = vi.fn().mockImplementationOnce(() => gate.promise);
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, {
      save,
      remove: vi.fn(),
      onFailure,
    });

    saver.queue(layoutWith(["inventory"]));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    // A newer layout is wanted while the first save is still in flight.
    saver.queue(layoutWith(["metrics"]));
    gate.reject(new Error("offline"));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));

    // The first save failed, but a newer layout was wanted, so the failure is
    // stale and must not roll back the newer change.
    expect(onFailure).not.toHaveBeenCalled();
    expect(saver.lastSaved).toEqual(layoutWith(["metrics"]));
  });

  it("deletes the stored layout on reset and returns to the default", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const saver = new LayoutSaver(layoutWith(["inventory"]), {
      save: vi.fn(),
      remove,
    });
    const ok = await saver.reset();
    expect(ok).toBe(true);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(saver.lastSaved).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("reports a failed reset without changing the saved layout", async () => {
    const onFailure = vi.fn();
    const saver = new LayoutSaver(layoutWith(["inventory"]), {
      save: vi.fn(),
      remove: vi.fn().mockRejectedValue(new Error("offline")),
      onFailure,
    });
    const ok = await saver.reset();
    expect(ok).toBe(false);
    expect(saver.lastSaved).toEqual(layoutWith(["inventory"]));
  });

  it("drops a queued layout when discarded", async () => {
    const gate = deferred<void>();
    const save = vi.fn().mockImplementation(() => gate.promise);
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, { save, remove: vi.fn() });
    saver.queue(layoutWith(["inventory"]));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    saver.queue(layoutWith(["projects"]));
    saver.discard();
    gate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("deletes after an in-flight save finishes, so the reset is the last write", async () => {
    const gate = deferred<void>();
    const order: string[] = [];
    const save = vi.fn().mockImplementation(() => {
      order.push("save:start");
      return gate.promise.then(() => {
        order.push("save:end");
      });
    });
    const remove = vi.fn().mockImplementation(async () => {
      order.push("remove");
    });
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, { save, remove });

    saver.queue(layoutWith(["inventory"]));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const resetting = saver.reset();
    gate.resolve();
    await resetting;

    expect(order).toEqual(["save:start", "save:end", "remove"]);
    expect(saver.lastSaved).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("saves a change made while a reset runs after the delete", async () => {
    const remove = vi.fn().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = new LayoutSaver(DEFAULT_NAV_LAYOUT, { save, remove });

    const resetting = saver.reset();
    saver.queue(layoutWith(["metrics"]));
    await resetting;
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    expect(save).toHaveBeenCalledWith(layoutWith(["metrics"]));
    expect(saver.lastSaved).toEqual(layoutWith(["metrics"]));
  });
});
