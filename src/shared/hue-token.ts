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
 * `default` has no color word. Gray has no plain `-text` or `-line-soft-overlay`
 * in Notion's set, so it takes its nearest own names.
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
    return 'var(--blok-gray-line-overlay)';
  }

  return `var(--blok-${color}-${role})`;
};
