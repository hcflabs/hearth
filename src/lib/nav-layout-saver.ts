import { DEFAULT_NAV_LAYOUT, type NavLayout } from "@/lib/nav-layout";

export interface LayoutSaverOptions {
  /** Persists a layout. Throwing means the save failed. */
  save: (layout: NavLayout) => Promise<void>;
  /** Deletes the stored layout, restoring the default. */
  remove: () => Promise<void>;
  /**
   * Called when a save fails and the failure still applies to what the
   * caller is showing. `lastSaved` is the layout to fall back to.
   */
  onFailure?: (message: string, failedLayout: NavLayout, lastSaved: NavLayout) => void;
  /** Called after a successful save. */
  onSuccess?: (layout: NavLayout) => void;
}

export const SAVE_FAILED_MESSAGE = "That sidebar change didn't save. Try again.";

/**
 * Serializes layout writes: one request at a time, and only the latest
 * pending layout is sent once the in-flight request finishes.
 *
 * The saver also knows which layout the caller currently wants stored. A
 * failure is only reported when the failed layout is still the wanted one,
 * so a stale failure never rolls back a newer change or a reset.
 */
export class LayoutSaver {
  private saved: NavLayout;
  private pending: NavLayout | null = null;
  private inFlight = false;
  private inFlightPromise: Promise<void> | null = null;
  private resetting = false;
  /** The layout the caller currently wants stored. */
  private desired: NavLayout;

  constructor(
    initial: NavLayout,
    private readonly options: LayoutSaverOptions,
  ) {
    this.saved = initial;
    this.desired = initial;
  }

  /** The last layout known to be stored. */
  get lastSaved(): NavLayout {
    return this.saved;
  }

  /** The layout the caller currently wants stored. */
  get wanted(): NavLayout {
    return this.desired;
  }

  /** Queues a layout to save. */
  queue(layout: NavLayout): void {
    this.desired = layout;
    this.pending = layout;
    void this.flush();
  }

  /** Clears any queued layout without saving it. */
  discard(): void {
    this.pending = null;
  }

  /**
   * Deletes the stored layout. Resolves once the delete succeeded.
   *
   * A save that is already in flight is awaited first: the delete has to be
   * the last write, or the stale layout would come back with the next reload.
   * Changes made while the reset runs are saved afterwards, so the newest
   * change still wins.
   */
  async reset(): Promise<boolean> {
    this.resetting = true;
    this.pending = null;
    const previousDesired = this.desired;
    const resetTarget: NavLayout = { ...DEFAULT_NAV_LAYOUT };
    this.desired = resetTarget;
    if (this.inFlightPromise) {
      try {
        await this.inFlightPromise;
      } catch {
        // The failed save is reported by its own handler.
      }
    }
    try {
      await this.options.remove();
      this.saved = resetTarget;
      return true;
    } catch {
      // The delete failed, so the previous layout stays wanted unless a newer
      // change was queued while the reset was running.
      if (this.desired === resetTarget) this.desired = previousDesired;
      return false;
    } finally {
      this.resetting = false;
      if (this.pending) void this.flush();
    }
  }

  private async flush(): Promise<void> {
    if (this.inFlight || this.resetting) return;
    const next = this.pending;
    if (!next) return;
    this.pending = null;
    this.inFlight = true;
    this.inFlightPromise = this.runSave(next).finally(() => {
      this.inFlight = false;
      this.inFlightPromise = null;
      if (this.pending) void this.flush();
    });
    await this.inFlightPromise;
  }

  private async runSave(next: NavLayout): Promise<void> {
    try {
      await this.options.save(next);
      this.saved = next;
      this.options.onSuccess?.(next);
    } catch {
      // A newer layout is wanted, so this failure is stale: the newer write
      // follows and reporting it would roll back the newer change.
      if (this.desired !== next) return;
      this.pending = null;
      this.desired = this.saved;
      this.options.onFailure?.(SAVE_FAILED_MESSAGE, next, this.saved);
    }
  }
}
