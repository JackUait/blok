import type { ResolvedContrast, ContrastMode } from '../../../types/api/contrast';
import { Module } from '../__module';

const HIGH_MQ = '(prefers-contrast: more)';
const ATTR = 'data-blok-contrast';

/**
 * Module-level counter of active ContrastManager instances.
 * Prevents premature attribute cleanup when multiple Blok instances coexist.
 */
const state = { activeInstances: 0 };

/** The open editors with a mode of their own. The page shows the last one. */
const ownModes = new Map<ContrastManager, Exclude<ContrastMode, 'auto'>>();

/**
 * Reset the instance counter. Exported for testing only.
 */
export function resetActiveInstances(): void {
  state.activeInstances = 0;
  ownModes.clear();
}

/**
 * Manages the editor contrast.
 *
 * Sets `data-blok-contrast` on `document.documentElement` to control
 * CSS custom property values for normal/high appearance.
 */
export class ContrastManager extends Module {
  private mode: ContrastMode = 'auto';
  private resolved: ResolvedContrast = 'normal';
  private mediaQuery: MediaQueryList | null = null;
  /** Whether prepare() ran. A start that failed earlier must not take another editor off the shared count. */
  private counted = false;
  private readonly onMediaChange = (e: MediaQueryListEvent): void => {
    const newResolved: ResolvedContrast = e.matches ? 'high' : 'normal';

    if (newResolved !== this.resolved) {
      this.resolved = newResolved;
      this.fireCallback();
    }
  };

  /**
   * Called by Core after all modules are constructed and wired.
   */
  public prepare(): void {
    state.activeInstances++;
    this.counted = true;
    this.mode = this.config.contrast ?? 'auto';
    this.applyAttribute(false);
    this.resolved = this.deriveResolved();

    if (this.mode === 'auto') {
      this.addMediaListener();
    }
  }

  /**
   * Returns the current contrast mode.
   */
  public getMode(): ContrastMode {
    return this.mode;
  }

  /**
   * Returns the resolved contrast, evaluating OS preference if in auto mode.
   */
  public getResolved(): ResolvedContrast {
    return this.resolved;
  }

  /**
   * Sets the contrast mode at runtime.
   */
  public setMode(mode: ContrastMode): void {
    const prevResolved = this.resolved;

    if (this.mode === 'auto') {
      this.removeMediaListener();
    }

    this.mode = mode;
    this.applyAttribute(true);
    this.resolved = this.deriveResolved();

    if (this.mode === 'auto') {
      this.addMediaListener();
    }

    if (this.resolved !== prevResolved) {
      this.fireCallback();
    }
  }

  /**
   * Cleanup: remove listener and conditionally remove attribute.
   */
  public destroy(): void {
    this.removeMediaListener();
    ownModes.delete(this);

    if (this.counted) {
      this.counted = false;
      state.activeInstances--;
    }

    if (state.activeInstances <= 0) {
      state.activeInstances = 0;
      this.removeAttribute();
    }
  }

  // ─── Private ───────────────────────────────────────────────────────────────

  /**
   * @param explicit - true when called from setMode() (consumer API);
   *                   false when called from prepare() (initial construction).
   *                   During prepare(), skip setting the attribute if another
   *                   instance already controls it — prevents nested editors
   *                   (e.g. inside Columns) from overriding the parent contrast.
   */
  private applyAttribute(explicit: boolean): void {
    if (typeof document === 'undefined') {
      return;
    }

    const hadOwnMode = ownModes.delete(this);

    if (this.mode !== 'auto') {
      if (!explicit && state.activeInstances > 1 && document.documentElement.hasAttribute(ATTR)) {
        // It never showed, so it goes before the modes that did.
        const shown = [...ownModes];

        ownModes.clear();
        ownModes.set(this, this.mode);
        shown.forEach(([editor, mode]) => ownModes.set(editor, mode));

        return;
      }
      ownModes.set(this, this.mode);
      document.documentElement.setAttribute(ATTR, this.mode);

      return;
    }

    const last = [...ownModes.values()].pop();

    if (state.activeInstances <= 1 || (hadOwnMode && last === undefined)) {
      this.removeAttribute();
    } else if (hadOwnMode && last !== undefined) {
      document.documentElement.setAttribute(ATTR, last);
    }
  }

  private removeAttribute(): void {
    if (typeof document === 'undefined') {
      return;
    }

    document.documentElement.removeAttribute(ATTR);
  }

  private deriveResolved(): ResolvedContrast {
    if (this.mode !== 'auto') {
      return this.mode;
    }

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return 'normal';
    }

    return window.matchMedia(HIGH_MQ).matches ? 'high' : 'normal';
  }

  private addMediaListener(): void {
    // set('auto') before prepare() would otherwise leave the first listener behind.
    this.removeMediaListener();

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    this.mediaQuery = window.matchMedia(HIGH_MQ);
    this.mediaQuery.addEventListener('change', this.onMediaChange);
  }

  private removeMediaListener(): void {
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.onMediaChange);
      this.mediaQuery = null;
    }
  }

  private fireCallback(): void {
    const callback = this.config.onContrastChange;

    if (typeof callback === 'function') {
      callback(this.resolved);
    }
  }
}
