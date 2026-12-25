import type { ResolvedTheme, ThemeMode } from '../../../types/api/theme';
import { Module } from '../__module';

const DARK_MQ = '(prefers-color-scheme: dark)';
const ATTR = 'data-blok-theme';

/**
 * Module-level counter of active ThemeManager instances.
 * Prevents premature attribute cleanup when multiple Blok instances coexist.
 */
const state = { activeInstances: 0 };

/** The open editors with a mode of their own. The page shows the last one. */
const ownModes = new Map<ThemeManager, Exclude<ThemeMode, 'auto'>>();

/**
 * Reset the instance counter. Exported for testing only.
 */
export function resetActiveInstances(): void {
  state.activeInstances = 0;
  ownModes.clear();
}

/**
 * Manages the editor color theme.
 *
 * Sets `data-blok-theme` on `document.documentElement` to control
 * CSS custom property values for light/dark appearance.
 */
export class ThemeManager extends Module {
  private mode: ThemeMode = 'auto';
  private resolved: ResolvedTheme = 'light';
  private mediaQuery: MediaQueryList | null = null;
  /** Whether prepare() ran. A start that failed earlier must not take another editor off the shared count. */
  private counted = false;
  private readonly onMediaChange = (e: MediaQueryListEvent): void => {
    const newResolved: ResolvedTheme = e.matches ? 'dark' : 'light';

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
    this.mode = this.config.theme ?? 'auto';
    this.applyAttribute(false);
    this.resolved = this.deriveResolved();

    if (this.mode === 'auto') {
      this.addMediaListener();
    }
  }

  /**
   * Returns the current theme mode.
   */
  public getMode(): ThemeMode {
    return this.mode;
  }

  /**
   * Returns the resolved theme, evaluating OS preference if in auto mode.
   */
  public getResolved(): ResolvedTheme {
    return this.resolved;
  }

  /**
   * Sets the theme mode at runtime.
   */
  public setMode(mode: ThemeMode): void {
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
   *                   (e.g. inside Columns) from overriding the parent theme.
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

  private deriveResolved(): ResolvedTheme {
    if (this.mode !== 'auto') {
      return this.mode;
    }

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return 'light';
    }

    return window.matchMedia(DARK_MQ).matches ? 'dark' : 'light';
  }

  private addMediaListener(): void {
    // set('auto') before prepare() would otherwise leave the first listener behind.
    this.removeMediaListener();

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    this.mediaQuery = window.matchMedia(DARK_MQ);
    this.mediaQuery.addEventListener('change', this.onMediaChange);
  }

  private removeMediaListener(): void {
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.onMediaChange);
      this.mediaQuery = null;
    }
  }

  private fireCallback(): void {
    const callback = this.config.onThemeChange;

    if (typeof callback === 'function') {
      callback(this.resolved);
    }
  }
}
