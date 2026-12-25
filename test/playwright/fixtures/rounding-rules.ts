/**
 * The corner rules, measured from Notion (CLAUDE.md "Corner rules").
 * Pure and self-contained: the rounding law ships `expectedRadius.toString()` into the page,
 * so this function may not use imports, closures or helpers defined outside it.
 */

export type RoundRole = 'card' | 'hint' | 'inline-card' | 'dialog' | 'tabs' | 'selection' | 'row' | 'field' | 'checkbox' | 'mark' | 'block-fill' | 'cell-selection' | 'other';

export interface RoundBox {
  /** Border-box size in CSS px. */
  width: number;
  height: number;
  /** Corner radii now, in px: top-left, top-right, bottom-right, bottom-left. */
  radii: [number, number, number, number];
  /** Largest radius of a painted ::before / ::after, or 0. */
  pseudo: number;
  role: RoundRole;
}

export interface RoundParent {
  /** The radius the rules give the nearest rounded ancestor, minus its border (the corner at its padding edge). */
  radius: number;
  /** Gaps from the ancestor's padding edge: left, right, top, bottom. */
  insets: [number, number, number, number];
}

export interface RoundVerdict {
  /** The radius the rules want, or null when the element keeps its shape (pills, one-sided shapes). */
  expected: number | null;
  why: string;
}

export const expectedRadius = (box: RoundBox, parent: RoundParent | null): RoundVerdict => {
  const FLOOR = 4;
  const now = Math.max(box.radii[0], box.radii[1], box.radii[2], box.radii[3]);
  const isSurface = box.role === 'card' || box.role === 'inline-card' || box.role === 'dialog';

  if (isSurface && now === 0 && box.pseudo === 0) {
    return { expected: 0, why: 'square panel' };
  }
  if (box.role === 'card') {
    return { expected: 10, why: 'card' };
  }
  if (box.role === 'hint') {
    return { expected: 6, why: 'hint' };
  }
  if (box.role === 'inline-card') {
    return { expected: 14, why: 'inline toolbar card' };
  }
  if (box.role === 'dialog') {
    return { expected: 12, why: 'dialog' };
  }
  if (box.role === 'tabs') {
    return { expected: 16, why: 'tabs block frame' };
  }
  if (box.role === 'selection') {
    return { expected: 4, why: 'selection tint' };
  }

  const shown = Math.max(now, box.pseudo);

  if (shown >= Math.min(box.width, box.height) / 2 - 0.5) {
    return { expected: null, why: 'pill' };
  }

  const rounded = box.radii.map((r) => Math.round(r * 2));

  if (new Set(rounded).size > 1) {
    return { expected: null, why: 'one-sided shape' };
  }

  let own: number;
  let why: string;
  // The short side: a thin upright bar is a small control, not a tall one.
  const h = Math.round(Math.min(box.width, box.height) * 2) / 2;

  if (box.role === 'checkbox') {
    own = 1.5;
    why = 'checkbox';
  } else if (box.role === 'field') {
    own = 7;
    why = 'field';
  } else if (box.role === 'mark') {
    // A marked word is filled 1px past its letters with a 4 corner (468bea55). Its height is the font's own box.
    own = 4;
    why = 'marked text';
  } else if (box.role === 'block-fill') {
    // A block's background fill (USER, 2026-12-14): less round than Notion's 6, whatever its height.
    own = 3;
    why = 'block fill';
  } else if (box.role === 'cell-selection') {
    // A picked table cell's ring, database or simple table: corner 2 at any height (CLAUDE.md highlight rule 7, 5791ddf913, b7ff6785a7).
    own = 2;
    why = 'cell selection';
  } else if (h <= 20) {
    own = 4;
    why = `${h}px tall`;
  } else if (h <= 34) {
    own = 6;
    why = `${h}px tall`;
  } else if (box.role === 'row') {
    own = 6;
    why = `${h}px tall row`;
  } else {
    own = 10;
    why = `${h}px tall`;
  }

  // Only rows and controls nest (Notion: menu rows, toolbar buttons). A large part keeps its own corner,
  // as Notion's board card does 8px inside its column, unless it sits flush against the parent's edge.
  const large = h > 34 && box.role !== 'row' && box.role !== 'field';
  const flush = parent !== null && Math.min(...parent.insets.map((v) => Math.max(0, v))) <= 1;

  if (parent === null || parent.radius <= 0 || own < FLOOR || (large && !flush)) {
    return { expected: own, why };
  }
  const near = parent.insets.map((v) => Math.max(0, v)).filter((v) => v < parent.radius);

  if (near.length === 0) {
    return { expected: own, why };
  }
  const inset = Math.min(...near);
  const nested = Math.max(FLOOR, Math.min(own, parent.radius - inset));

  if (nested !== own) {
    why += `, ${Math.round(inset * 10) / 10}px inside a ${parent.radius} corner`;
  }

  return { expected: nested, why };
};
