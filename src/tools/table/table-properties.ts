export const BLEED_START = '--_blok-table-bleed-start';
export const BLEED_END = '--_blok-table-bleed-end';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The selection tint's insets, read by the selection layer in main.css. */
export const TINT_INSETS = SIDES.map((side) => `--_blok-selection-${side}`);

const registration = { done: false };

const register = (name: string, inherits: boolean): void => {
  try {
    CSS.registerProperty({ name, syntax: '<length>', inherits, initialValue: '0px' });
  } catch {
    // Already registered: another Blok bundle on the page did it.
  }
};

/**
 * Registers the vars tables.css and main.css read. Each one makes the browser
 * restyle the whole page, so this runs before the blocks exist (Table.prepare).
 * A var that is not inherited restyles only its own element on a write, not every cell.
 * Not `@property`: the generated view.css keeps every one, and the view has no use for these.
 */
export const registerTableProperties = (): void => {
  if (registration.done || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') {
    return;
  }
  registration.done = true;
  [BLEED_START, BLEED_END].forEach((name) => register(name, true));
  ['--_blok-table-hang', '--_blok-table-end-room', ...TINT_INSETS].forEach((name) => register(name, false));
};
