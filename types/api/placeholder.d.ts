/**
 * Describes Blok's placeholder API for controlling the editor-level placeholder
 * (the hint shown on the empty default block) at runtime.
 */
export interface Placeholder {
  /**
   * Returns the current editor placeholder.
   * @returns the placeholder text, or `false` when disabled.
   */
  get(): string | false;

  /**
   * Sets the editor placeholder. Updates existing blocks in place and applies to
   * blocks created afterward. Pass `false` to clear it, or `undefined` to bring
   * the default hint back.
   * @param value - new placeholder text, false to disable it, undefined for the default
   */
  set(value: string | false | undefined): void;
}
