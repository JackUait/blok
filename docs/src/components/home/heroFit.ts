/**
 * The headline's font size as a share of its width: the size at which the
 * widest line is as wide as the headline. Null until the lines have a width.
 * Rounded down, so the widest line never grows past the tile.
 */
export const heroScale = (lineWidths: readonly number[], fontSize: number): number | null => {
  const widest = Math.max(0, ...lineWidths);
  if (widest <= 0 || fontSize <= 0) return null;
  return Math.floor((fontSize / widest) * 10000) / 10000;
};

/** "3.0.2" → "3.0". */
export const minorVersion = (version: string): string => version.split('.').slice(0, 2).join('.');
