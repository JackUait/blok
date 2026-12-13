import { FACES } from './greetings';

const loads = new Map<string, Promise<void>>();

/**
 * Fetches the font a greeting is written in. Nothing is fetched until a greeting asks,
 * and two faces that share a file (Latin and Cyrillic) fetch it once.
 * Always resolves: a greeting whose font failed is written in the fallback face.
 */
export const loadFace = (id: string): Promise<void> => {
  if (!Object.hasOwn(FACES, id) || typeof FontFace === 'undefined' || !document.fonts) return Promise.resolve();

  const { family, weight, style, file } = FACES[id];
  const known = loads.get(file);

  if (known) return known;

  const font = new FontFace(family, `url("/fonts/hello/${file}") format("woff2")`, { weight: String(weight), style });
  const load = font.load().then(
    () => { document.fonts.add(font); },
    () => undefined,
  );

  loads.set(file, load);

  return load;
};
