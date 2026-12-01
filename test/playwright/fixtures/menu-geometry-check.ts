/**
 * The menu geometry check, run inside the page (CLAUDE.md "Menu geometry mantra").
 * Pure DOM: takes a card and selectors, returns every number that breaks the rules.
 */

/** Selectors are relative to the card. Row parts are relative to a row. */
export interface MenuParts {
  /** Every hover plate (a row). */
  rows: string;
  /** Inside a row: the lead icon box. Rows without one start their text on 12. */
  icon?: string;
  /** Inside a row: the label element whose text box starts on 40 (12 when there is no icon). */
  label?: string;
  /** Inside a row: things that end on the right content edge (shortcut, "›" box, "✓", switch). */
  trailing?: string;
  /** Divider lines. */
  lines?: string;
  /** The search field's box. */
  field?: string;
  /** Section labels, headings and footer notes whose text starts on 12. */
  texts?: string;
  /** Rows sit in more than one column: check left edges of the first column only, skip the right edge. */
  columns?: boolean;
  /** Rows may hold two lines and grow past 28. */
  multiline?: boolean;
}

export interface Rule { what: string; got: number; want: number }

/** Takes the card and its parts; returns the broken rules. Tolerance is half a pixel. */
export const checkMenu = (card: Element, parts: MenuParts): Rule[] => {
  const PLATE = 4;
  const EDGE = 12;
  const LABEL = 40;
  const ROW = 28;
  const GAP = 1;
  const CLEAR = 4;
  const FIELD = 28;
  const FIELD_TEXT = 18;
  const broken: Rule[] = [];
  const c = card.getBoundingClientRect();
  const near = (what: string, got: number, want: number): void => {
    if (Math.abs(got - want) > 0.5) {
      broken.push({ what, got: Math.round(got * 10) / 10, want });
    }
  };
  const shown = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);

    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden';
  };
  const all = (root: Element, selector: string | undefined): Element[] => (selector === undefined ? [] : [...root.querySelectorAll(selector)].filter(shown));
  const textBox = (el: Element): DOMRect | null => {
    const range = document.createRange();

    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();

    return r.width > 0 ? r : null;
  };
  const rows = all(card, parts.rows);

  if (rows.length === 0) {
    broken.push({ what: 'no rows found', got: 0, want: 1 });

    return broken;
  }
  const firstColumn = rows.filter((row) => row.getBoundingClientRect().left - c.left < c.width / 3);

  firstColumn.forEach((row, i) => {
    const r = row.getBoundingClientRect();
    const name = `row ${i + 1} "${(row.textContent ?? '').trim().slice(0, 24)}"`;

    near(`${name}: plate from left`, r.left - c.left, PLATE);
    if (parts.columns !== true) {
      near(`${name}: plate from right`, c.right - r.right, PLATE);
    }
    if (parts.multiline === true) {
      if (r.height < ROW - 0.5) broken.push({ what: `${name}: plate height`, got: r.height, want: ROW });
    } else {
      near(`${name}: plate height`, r.height, ROW);
    }
    const icon = parts.icon === undefined ? null : row.querySelector(parts.icon);
    // Boxes, not ink: a reserved icon box counts even while its mark is hidden (an unchecked "✓").
    const hasIcon = icon !== null && icon.getBoundingClientRect().width > 0;

    if (hasIcon) {
      const ir = icon.getBoundingClientRect();

      near(`${name}: icon box from left`, ir.left - c.left, EDGE);
      near(`${name}: icon box width`, ir.width, 20);
    }
    const label = parts.label === undefined ? null : row.querySelector(parts.label);
    const t = label === null ? null : textBox(label);

    if (t !== null) {
      near(`${name}: label from left`, t.left - c.left, hasIcon ? LABEL : EDGE);
    }
    const ends = parts.columns === true ? [] : all(row, parts.trailing);

    for (const end of ends) {
      const box = end.children.length === 0 && (end.textContent ?? '').trim() !== '' ? textBox(end) : end.getBoundingClientRect();

      if (box !== null) near(`${name}: "${(end.textContent ?? '').trim() || end.tagName.toLowerCase()}" end from right`, c.right - box.right, EDGE);
    }
  });
  // Neighbouring plates in one column sit 1px apart.
  for (let i = 1; i < firstColumn.length; i++) {
    const prev = firstColumn[i - 1];
    const next = firstColumn[i];
    const between = prev.nextElementSibling === next || prev.parentElement?.nextElementSibling === next.parentElement;

    if (between && prev.nextElementSibling === next) {
      near(`gap after row ${i}`, next.getBoundingClientRect().top - prev.getBoundingClientRect().bottom, GAP);
    }
  }
  const plates = rows.map((row) => row.getBoundingClientRect());

  all(card, parts.lines).forEach((line, i) => {
    const r = line.getBoundingClientRect();

    near(`line ${i + 1}: from left`, r.left - c.left, EDGE);
    near(`line ${i + 1}: from right`, c.right - r.right, EDGE);
    const above = plates.filter((p) => p.bottom <= r.top + 0.5).sort((a, b) => b.bottom - a.bottom)[0];
    const below = plates.filter((p) => p.top >= r.bottom - 0.5).sort((a, b) => a.top - b.top)[0];

    if (above !== undefined && r.top - above.bottom < 12) near(`line ${i + 1}: clear of the row above`, r.top - above.bottom, CLEAR);
    if (below !== undefined && below.top - r.bottom < 12) near(`line ${i + 1}: clear of the row below`, below.top - r.bottom, CLEAR);
  });
  all(card, parts.field).slice(0, 1).forEach((field) => {
    const r = field.getBoundingClientRect();

    near('field: from left', r.left - c.left, EDGE);
    near('field: from right', c.right - r.right, EDGE);
    near('field: from top', r.top - c.top, EDGE);
    near('field: height', r.height, FIELD);
    const input = field instanceof HTMLInputElement ? field : field.querySelector('input');

    if (input instanceof HTMLInputElement) {
      const s = getComputedStyle(input);
      const fs = getComputedStyle(field, '::before');
      const glyph = fs.content !== 'none' && fs.display !== 'none' && fs.width !== 'auto';

      if (!glyph) {
        near('field: text from left', input.getBoundingClientRect().left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft) - c.left, FIELD_TEXT);
      }
    }
  });
  all(card, parts.texts).forEach((el) => {
    const t = textBox(el);

    // In a two-column menu only the first column's labels meet the left edge.
    if (parts.columns === true && t !== null && t.left - c.left > c.width / 3) return;

    if (t !== null) near(`"${(el.textContent ?? '').trim().slice(0, 24)}": text from left`, t.left - c.left, EDGE);
  });
  // The first and last plate keep 4px from the card when nothing else is there.
  const firstTop = plates[0].top - c.top;
  const lastBottom = c.bottom - plates[plates.length - 1].bottom;

  if (firstTop >= 0 && firstTop < EDGE) near('first row from top', firstTop, PLATE);
  if (lastBottom >= 0 && lastBottom < EDGE) near('last row from bottom', lastBottom, PLATE);

  return broken;
};
