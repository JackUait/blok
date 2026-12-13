const DARK_INK = '#1f1f1d';

/** The ink that reads on a `#rrggbb` color: dark on a light color, white on the rest. */
export const inkOn = (hex: string): string => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);

  if (!match) {
    return DARK_INK;
  }

  const n = parseInt(match[1], 16);
  const light = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;

  return light > 0.6 ? DARK_INK : '#fff';
};

/** An address as people read it: no scheme, no "www.". */
export const bare = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '');
