/** The roles a colored part paints from: tags, board columns, dots, bars, callouts. */
export const HUE_ROLES = [
  'text',
  'text-soft',
  'text-accent',
  'text-deep',
  'icon-accent',
  'fill-soft',
  'fill-page',
  'fill-raised',
  'fill-page-overlay',
  'fill-soft-overlay',
  'fill-strong-overlay',
  'fill-hover-overlay',
  'line-soft-overlay',
] as const;

export type HueRole = typeof HUE_ROLES[number];

/**
 * A color's role token, e.g. `var(--blok-blue-fill-strong-overlay)`.
 * `default` has no color word. Gray has no plain `-text` in Notion's set, so it
 * takes `-text-main`. Gray's `-line-soft-overlay` is dropped as an exact copy of
 * the neutral one, so gray takes that.
 *
 * @param color - a color name or `default`
 * @param role - the part's role
 */
export const hueToken = (color: string, role: HueRole): string => {
  if (color === 'default') {
    return `var(--blok-${role})`;
  }
  if (color === 'gray' && role === 'text') {
    return 'var(--blok-gray-text-main)';
  }
  if (color === 'gray' && role === 'line-soft-overlay') {
    return 'var(--blok-line-soft-overlay)';
  }

  return `var(--blok-${color}-${role})`;
};

/**
 * The ink of a board column's count, "+ New page" and header glyph text.
 * Text keeps 4.5:1 contrast: a hue's `-text-accent` is 2.2 to 3.7:1 on its
 * column tint in light, so a hue takes its tag ink. Gray takes the neutral
 * soft ink, nearest Notion's measured gray count. Default keeps the plain accent.
 *
 * @param color - a color name or `default`
 */
export const columnAccent = (color: string): string => {
  if (color === 'default') {
    return 'var(--blok-text-accent)';
  }
  if (color === 'gray') {
    return 'var(--blok-text-soft)';
  }

  return hueToken(color, 'text');
};
