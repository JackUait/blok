/**
 * The drawings in the Markup tray and in its width row: a string per drawing,
 * and the helper that turns one into svg nodes.
 * Every colour comes from markup-panel.css through a class or currentColor.
 */

export type TrayTool = 'pen' | 'highlighter' | 'eraser';
export type SizeCellKind = TrayTool | 'text';
type SizeIndex = 0 | 1 | 2;

const ART = 'blok-darkroom__markup-art';

/** Half the width of each tool's working end, Thin to Thick, on the 40-unit canvas. */
export const TIP_HALF_WIDTHS: Readonly<Record<TrayTool, readonly [number, number, number]>> = {
  pen: [1.6, 3.2, 5.2],
  highlighter: [3, 5, 7.2],
  eraser: [7, 9.5, 12],
};

/** How much wider the holder's mouth is than the insert, each side. */
const MOUTH: Readonly<Record<TrayTool, number>> = { pen: 1, highlighter: 1.4, eraser: 0.8 };

/**
 * Every tool is a holder with an insert. Only the insert changes size, and the
 * mouth always closes around it, so no width draws a tip wider than what holds it.
 */
export function tipGeometry(tool: TrayTool, w: number): { insert: number; mouth: number } {
  return { insert: w, mouth: w + MOUTH[tool] };
}

/** How far the chisel's high corner stands above its low one. Linear in width: one cut angle. */
export const chiselRise = (w: number): number => 0.9 * w;

const STIFFNESS = 420;
/** Critical damping for STIFFNESS (2 * sqrt(420)). Lower it and the tip swings past its width. */
const DAMPING = 41;

/** One step of the tip towards its width. It arrives once and never passes it. */
export function stepTip(x: number, v: number, target: number, dt: number): { x: number; v: number } {
  const nextV = v + ((target - x) * STIFFNESS - v * DAMPING) * dt;
  const nextX = x + nextV * dt;
  const passed = (target - x) * (target - nextX) < 0;

  return passed ? { x: target, v: 0 } : { x: nextX, v: nextV };
}

const n = (value: number): number => Math.round(value * 100) / 100;

/** The inside of a 40 by 96 svg: one tool, standing, its working end `w` wide each side. */
export function instrumentArt(tool: TrayTool, w: number): string {
  const shade = `blok-markup-shade-${tool}`;
  const { mouth } = tipGeometry(tool, w);
  const defs = `<defs><linearGradient id="${shade}" x1="0" x2="1" y1="0" y2="0">`
    + `<stop class="${ART}-shadow" offset="0" stop-opacity="0.3"/><stop class="${ART}-light" offset="0.3" stop-opacity="0.3"/>`
    + `<stop class="${ART}-light" offset="0.58" stop-opacity="0"/><stop class="${ART}-shadow" offset="1" stop-opacity="0.32"/>`
    + '</linearGradient></defs>';
  // Each part is drawn twice: its colour, then the shared round shading over it.
  const part = (d: string, cls: string, role?: string): string =>
    `<path class="${ART}-${cls}"${role === undefined ? '' : ` data-part="${role}"`} stroke-linejoin="round" d="${d}"/><path d="${d}" fill="url(#${shade})"/>`;
  const seam = (d: string): string => `<path class="${ART}-seam" d="${d}"/>`;

  if (tool === 'pen') {
    // A felt bullet in a cone. A wider felt is also longer.
    const top = 8.5 + 1.6 * w;

    return defs
      + part(`M${n(20 - w)} ${n(top + 1)} V${n(4.5 + w)} a${n(w)} ${n(w)} 0 0 1 ${n(w * 2)} 0 V${n(top + 1)} Z`, 'ink', 'insert')
      + part(`M${n(20 - mouth)} ${n(top)} H${n(20 + mouth)} L28 37 H12 Z`, 'cone', 'holder')
      + part('M12 43 H28 V100 H12 Z', 'body')
      + part('M12 37 H28 V43 H12 Z', 'ink')
      + seam('M12 43 H28');
  }
  if (tool === 'highlighter') {
    const high = 6 + 1.25 * w;
    const low = high - chiselRise(w);

    return defs
      + part(`M${n(20 - w)} 22 V${n(21 - low)} L${n(20 + w)} ${n(21 - high)} V22 Z`, 'ink', 'insert')
      + part(`M${n(20 - mouth)} 21 H${n(20 + mouth)} V29 H${n(20 - mouth)} Z`, 'neck', 'holder')
      + part(`M${n(20 - mouth)} 29 H${n(20 + mouth)} L31 38 H9 Z`, 'body')
      + part('M9 44 H31 V100 H9 Z', 'body')
      + part('M9 38 H31 V44 H9 Z', 'ink')
      + seam('M9 44 H31');
  }
  // A rubber block standing in its paper sleeve, flat on top.
  const corner = 2.6;

  return defs
    + part(`M${n(20 - w)} 33 V${n(7 + corner)} q0 ${-corner} ${corner} ${-corner} H${n(20 + w - corner)} q${corner} 0 ${corner} ${corner} V33 Z`, 'rubber', 'insert')
    + part(`M${n(20 - mouth)} 30 H${n(20 + mouth)} V100 H${n(20 - mouth)} Z`, 'body', 'holder')
    + part(`M${n(20 - mouth)} 37 H${n(20 + mouth)} V41 H${n(20 - mouth)} Z`, 'neck')
    + seam(`M${n(20 - mouth)} 30.4 H${n(20 + mouth)}`);
}

const CELL = 'blok-darkroom__markup-cell';
/** The line every cell is built on: the pen draws it, the highlighter widens it. */
const LINE = 'M6 18 C 10 6, 15 6, 18 14 S 26 22, 30 10';
const PEN_WIDTHS = [1.5, 3, 5.5] as const;
const HIGHLIGHTER_SCALE = 1.9;
const LETTER_SIZES = [10, 14, 19] as const;
const ERASER_BANDS = [4, 6.8, 10.5] as const;
const RULED = [8, 14, 20].map((y) => `M6 ${y} c 4 -2.2, 8 2.2, 12 0 s 8 -2.2, 12 0`).join(' ');

/**
 * One size of the width row, as the mark that size makes: a pen line, a
 * highlighter band, a letter, or a band the eraser clears through three ruled lines.
 * With `wipeDelay` set, the eraser band draws itself on once, after that many ms.
 */
export function sizeCellArt(kind: SizeCellKind, index: SizeIndex, wipeDelay?: number): string {
  const box = (inner: string): string =>
    `<svg class="${CELL}" viewBox="0 0 36 28" width="36" height="28" aria-hidden="true" focusable="false">${inner}</svg>`;
  const stroke = (d: string, width: number, role: string, opacity = 1): string =>
    // The rim sits under the mark and shows only for ink too dark to read on the panel.
    `<path class="${CELL}-rim" d="${d}" fill="none" stroke-width="${n(width + 1.5)}" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path data-part="${role}" d="${d}" fill="none" stroke="currentColor" stroke-width="${n(width)}" stroke-opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"/>`;

  if (kind === 'text') {
    return box(`<text class="${CELL}-letter" x="18" y="14.5" text-anchor="middle" dominant-baseline="central" font-weight="700" font-size="${LETTER_SIZES[index]}" fill="currentColor">A</text>`);
  }
  if (kind === 'pen') return box(stroke(LINE, PEN_WIDTHS[index], 'mark'));
  if (kind === 'highlighter') return box(stroke(LINE, PEN_WIDTHS[index] * HIGHLIGHTER_SCALE, 'mark', 0.6));

  const id = `blok-markup-cell-${index}`;
  const wipe = wipeDelay === undefined ? '' : ` class="blok-darkroom__markup-wipe" style="--blok-markup-wipe-delay:${wipeDelay}ms"`;
  const lines = stroke(RULED, 2.2, 'lines');

  return box(
    `<filter id="${id}-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.3"/></filter>`
    + `<mask id="${id}"><rect width="36" height="28" fill="white"/>`
    + `<path${wipe} data-part="band" pathLength="1" d="M12.5 27.5 Q 16.5 14 23.5 0.5" fill="none" stroke="black" stroke-width="${ERASER_BANDS[index]}" stroke-linecap="round" filter="url(#${id}-soft)"/></mask>`
    + `<g data-part="ghost" opacity="0.13">${lines}</g><g mask="url(#${id})">${lines}</g>`
  );
}

/** Parses a drawing built here into svg nodes. The strings hold no outside input. */
export function svgNodes(inner: string): Node[] {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml');

  return [...doc.documentElement.childNodes].map((node) => document.importNode(node, true));
}
