import type { ImageCropShape } from '../../../../types/tools/image';

/**
 * The crop shape tiles draw the shape they give. They are diagrams, not icons:
 * the Free one is redrawn from the live crop, so none of them can be a fixed export.
 * They follow the icon rules all the same: 20 canvas, 1.25 round line, house frames.
 */
const FRAME = 14;
const SQUARE = 13;
const RADIUS = 2.5;
const ARM = 2;
/** The thinnest a live frame is drawn, so its corners stay four separate strokes. */
const THIN = 5.5;
/** The resting Free frame: the house landscape panel. */
const REST = { w: FRAME, h: 11 };

const n = (v: number): number => Number(v.toFixed(2));

const open = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';

/** Four corner brackets of a w × h frame centred on the canvas. */
export function cornersPath(w: number, h: number): string {
  const x = 10 - w / 2;
  const y = 10 - h / 2;
  const right = x + w;
  const bottom = y + h;
  // 1.25 is half the shortest straight run a corner keeps.
  const r = Math.max(0.5, Math.min(RADIUS, w / 2 - 1.25, h / 2 - 1.25));
  // 2.5 is the clear gap two facing arms keep between them.
  const ax = Math.max(0, Math.min(ARM, (w - 2 * r - 2.5) / 2));
  const ay = Math.max(0, Math.min(ARM, (h - 2 * r - 2.5) / 2));
  const arc = `a${n(r)} ${n(r)} 0 0 1`;

  return [
    `M${n(x)} ${n(y + r + ay)}V${n(y + r)}${arc} ${n(r)}-${n(r)}h${n(ax)}`,
    `M${n(right - r - ax)} ${n(y)}h${n(ax)}${arc} ${n(r)} ${n(r)}v${n(ay)}`,
    `M${n(right)} ${n(bottom - r - ay)}v${n(ay)}${arc}-${n(r)} ${n(r)}h-${n(ax)}`,
    `M${n(x + r + ax)} ${n(bottom)}h-${n(ax)}${arc}-${n(r)}-${n(r)}v-${n(ay)}`,
  ].join('');
}

/** The Free corners for a crop that is `aspect` times as wide as it is tall. */
export function freeCornersPath(aspect: number): string {
  if (!Number.isFinite(aspect) || aspect <= 0) return cornersPath(REST.w, REST.h);

  return aspect >= 1
    ? cornersPath(FRAME, Math.min(FRAME, Math.max(THIN, FRAME / aspect)))
    : cornersPath(Math.min(FRAME, Math.max(THIN, FRAME * aspect)), FRAME);
}

const rect = (w: number, h: number): string =>
  `<rect x="${n(10 - w / 2)}" y="${n(10 - h / 2)}" width="${n(w)}" height="${n(h)}" rx="${RADIUS}"/>`;

/** `value` is the width over the height; null is a free shape. */
export function shapeGlyph(shape: 'rect' | ImageCropShape, value: number | null, portrait: boolean): string {
  if (shape === 'circle') return `${open}<circle cx="10" cy="10" r="7"/></svg>`;
  if (shape === 'ellipse') return `${open}<ellipse cx="10" cy="10" rx="7" ry="5"/></svg>`;
  if (value === null) return `${open}<path data-role="shape-free" d="${cornersPath(REST.w, REST.h)}"/></svg>`;
  if (value === 1) return `${open}${rect(SQUARE, SQUARE)}</svg>`;
  // 14 / (16 / 9) is 7.875; the house grid wants 8.
  const short = Math.round((FRAME / value) * 4) / 4;

  return `${open}${portrait ? rect(short, FRAME) : rect(FRAME, short)}</svg>`;
}
