/** Must match the `blok-drop-fade-out` animation in main.css. */
export const DROP_PAINT_FADE_OUT_MS = 200;

const px = (value: string): number | null => (value === '' || value === 'auto' ? null : parseFloat(value));

/** The x/y translation of a computed `matrix(...)` transform. */
const translation = (transform: string): [number, number] => {
  const match = /matrix\(([^)]+)\)/.exec(transform);
  const parts = match === null ? [] : match[1].split(',').map(Number);

  return [parts[4] ?? 0, parts[5] ?? 0];
};

/** A copy of what a pseudo-element paints, at its spot in the viewport, or null when it paints nothing. */
const copyPseudo = (element: HTMLElement, pseudo: '::before' | '::after'): HTMLElement | null => {
  const style = getComputedStyle(element, pseudo);
  const width = px(style.width);
  const height = px(style.height);

  if (style.content === 'none' || style.content === '' || style.display === 'none' || width === null || height === null) {
    return null;
  }

  const box = element.getBoundingClientRect();
  const left = px(style.left) ?? 0;
  const top = px(style.top) ?? 0;
  const [dx, dy] = translation(style.transform);
  const copy = document.createElement('div');

  copy.style.position = 'fixed';
  copy.style.left = `${box.left + left + dx}px`;
  copy.style.top = `${box.top + top + dy}px`;
  copy.style.width = `${width}px`;
  copy.style.height = `${height}px`;
  copy.style.backgroundColor = style.backgroundColor;
  copy.style.backgroundImage = style.backgroundImage;
  copy.style.backgroundPosition = style.backgroundPosition;
  copy.style.backgroundSize = style.backgroundSize;
  copy.style.backgroundRepeat = style.backgroundRepeat;
  copy.style.boxShadow = style.boxShadow;
  copy.style.borderRadius = style.borderRadius;

  return copy;
};

/**
 * Copies what the given pseudo-elements paint, where they paint it now, into a
 * fixed layer that is not mounted yet. Null when nothing paints, or when the
 * user asks for no motion.
 * @param parts - the elements and pseudo-elements that paint the drop
 */
export const freezePaint = (parts: Array<[HTMLElement, '::before' | '::after']>): HTMLElement | null => {
  // Some hosts (jsdom) have no matchMedia.
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return null;
  }

  const copies = parts
    .map(([element, pseudo]) => copyPseudo(element, pseudo))
    .filter((copy): copy is HTMLElement => copy !== null);

  if (copies.length === 0) {
    return null;
  }

  const layer = document.createElement('div');

  layer.setAttribute('data-blok-drop-fade', '');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.pointerEvents = 'none';
  layer.style.position = 'fixed';
  layer.style.inset = '0';
  layer.style.zIndex = '10';
  layer.append(...copies);

  return layer;
};

/**
 * Notion's drop paint fades out over 200ms. Mounts a frozen layer, moved by
 * `shift` (a target the drop moved carries its line along), fades it, removes it.
 * @param mount - where the layer goes (the drag ghost's mount)
 * @param layer - from freezePaint
 * @param shift - how far the paint's block moved since the freeze
 */
export const fadeFrozen = (mount: HTMLElement, layer: HTMLElement, shift: { x: number; y: number } = { x: 0, y: 0 }): void => {
  if (shift.x !== 0 || shift.y !== 0) {
    layer.style.setProperty('transform', `translate(${shift.x}px, ${shift.y}px)`);
  }
  layer.style.setProperty('opacity', '0');
  layer.style.setProperty('animation', `blok-drop-fade-out ${DROP_PAINT_FADE_OUT_MS}ms ease`);
  mount.appendChild(layer);
  setTimeout(() => layer.remove(), DROP_PAINT_FADE_OUT_MS);
};
