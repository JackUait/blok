/**
 * Contrast mode set by the user.
 */
export type ContrastMode = 'high' | 'normal' | 'auto';

/**
 * Resolved contrast after evaluating OS preference (for 'auto' mode).
 */
export type ResolvedContrast = 'high' | 'normal';

/**
 * Describes the contrast API.
 */
export interface Contrast {
  /**
   * Returns the current contrast mode.
   */
  get(): ContrastMode;

  /**
   * Sets the contrast mode.
   */
  set(mode: ContrastMode): void;

  /**
   * Returns the resolved contrast ('high' or 'normal'), evaluating OS preference if mode is 'auto'.
   */
  getResolved(): ResolvedContrast;
}
