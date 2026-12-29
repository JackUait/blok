/** How far the table reaches past the text on each side, written on the block's content element. */
export const REACH = { start: '--_blok-table-reach-start', end: '--_blok-table-reach-end' } as const;

/** The same for the CSS of Blok 3.0 and older, where these are inherited. */
export const OLD_REACH = { start: '--_blok-table-bleed-start', end: '--_blok-table-bleed-end' } as const;

/** tables.css sets it on the table root when it reads {@link REACH}. */
export const READS_REACH = '--_blok-table-reads-reach';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The selection tint's insets, read by the selection layer in main.css. */
export const TINT_INSETS = SIDES.map((side) => `--_blok-selection-${side}`);

const registration = { done: false };

const register = (name: string): void => {
  try {
    CSS.registerProperty({ name, syntax: '<length>', inherits: false, initialValue: '0px' });
  } catch {
    // Already registered: another Blok bundle on the page did it.
  }
};

/**
 * Registers the vars tables.css and main.css read. Each one makes the browser
 * restyle the whole page, so this runs before the blocks exist (Table.prepare).
 * None is inherited, or a write can restyle every cell. tables.css and main.css pull
 * each one down with `inherit`, on every element between the write and its reader.
 * Not `@property`: the generated view.css keeps every one, and the view has no use for these.
 */
export const registerTableProperties = (): void => {
  if (registration.done || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') {
    return;
  }
  registration.done = true;
  [REACH.start, REACH.end, '--_blok-table-hang', '--_blok-table-end-room', ...TINT_INSETS].forEach(register);
};
