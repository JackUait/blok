/**
 * The menu gap check, run inside the page (CLAUDE.md "Menu gap rules").
 * Pure DOM and self-contained: Playwright ships the function into the page as is.
 * It lists the card's parts top to bottom, then checks every gap a rule names.
 * Text gaps are measured to the text itself, not to its line box.
 */

export interface GapOptions {
  /** 'panel' for the view settings panel and its pages (rule 9). */
  mode?: 'menu' | 'panel';
  /** The top field is not a search or a name field (a date input): rules 6 and 7 skip it. */
  skipField?: boolean;
  /** A gap Notion itself sets differently, measured live. Matched by the reported `what`; `why` names the measurement. */
  allow?: Array<{ what: string; want: number; why: string }>;
  /** The menu's own row selector (the registry's `parts.rows`): rows that carry no menu role are still rows. */
  rows?: string;
}

export interface GapBreak { rule: number; what: string; got: number; want: number }

export const checkGaps = (card: Element, options: GapOptions = {}): GapBreak[] => {
  const T = {
    plain: 4, topLabel: 10, labelRow: 9, groupLine: 9, lineLabel: 12, searchRow: 12, searchLabel: 18,
    nameRow: 8, headerLabel: 10, noteLine: 13, noteTitle: 6, noteGap: 4, noteBottom: 13,
    panelRowLine: 11, panelLineRow: 8, panelLineLabel: 16,
  };
  const panel = options.mode === 'panel';
  const C = card.getBoundingClientRect();
  const PLATE = '[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="option"],[data-blok-popover-item]';
  const transparent = (c: string): boolean => c === 'transparent' || /rgba\(\d+, \d+, \d+, 0\)/.test(c);
  const shown = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);

    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) !== 0 && r.bottom > C.top && r.top < C.bottom;
  };
  const inPlate = (el: Element): boolean => (el.closest(PLATE) !== null && el.closest(PLATE) !== el.closest('[data-blok-popover-container]'))
    || (options.rows !== undefined && el.closest(options.rows) !== null);

  interface Box { top: number; bottom: number; left: number; width: number }
  interface Part { kind: 'row' | 'field' | 'line' | 'button' | 'text'; top: number; bottom: number; text: string; size: number; search: boolean; short: boolean }
  const parts: Part[] = [];
  const add = (kind: Part['kind'], r: Box, extra: Partial<Part> = {}): void => {
    parts.push({ kind, top: r.top - C.top, bottom: r.bottom - C.top, text: '', size: 0, search: false, short: false, ...extra });
  };
  const textBox = (el: Element): Box | null => {
    const range = document.createRange();

    range.selectNodeContents(el);
    const rs = [...range.getClientRects()].filter((r) => r.width > 0);

    if (rs.length === 0) return null;
    const left = Math.min(...rs.map((r) => r.left));

    return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)), left, width: Math.max(...rs.map((r) => r.right)) - left };
  };

  const own = options.rows === undefined ? [] : [...card.querySelectorAll(options.rows)];
  const plates = [...new Set([...card.querySelectorAll(PLATE), ...own])].filter((e) => shown(e) && !(e.parentElement?.closest(PLATE)) && !own.some((o) => o !== e && o.contains(e)));

  plates.forEach((e) => add('row', e.getBoundingClientRect(), { text: (e.textContent ?? '').trim().slice(0, 24) }));

  // A field's visible box: the nearest ancestor 22-44 tall with a fill or a border.
  const fieldBox = (el: Element): Element => {
    let e: Element | null = el;

    for (let i = 0; e !== null && e !== card && i < 4; i++, e = e.parentElement) {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();

      if ((!transparent(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none') && r.height >= 22 && r.height <= 44) return e;
    }

    return el;
  };
  const inputs = [...card.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),textarea,[contenteditable="true"]')]
    .filter((e) => shown(e) && !inPlate(e));
  const fields = [...new Set(inputs.map(fieldBox))];

  fields.forEach((f) => {
    const input = f instanceof HTMLInputElement ? f : f.querySelector('input');
    const hint = input instanceof HTMLInputElement ? input.placeholder : '';
    const search = f.closest('[data-blok-field="search"]') !== null || f.querySelector('[data-blok-field="search"]') !== null
      || (input instanceof HTMLInputElement && (input.type === 'search' || /search|filter|find|sort by|type a|link/i.test(hint)));

    add('field', f.getBoundingClientRect(), { search });
  });

  const buttons = [...card.querySelectorAll('[role="button"],button')].filter((e) => shown(e) && !inPlate(e) && !fields.some((f) => f.contains(e) || e.contains(f)));

  buttons.forEach((e) => {
    const r = e.getBoundingClientRect();

    if (r.height >= 16) add('button', r, { text: (e.textContent ?? '').trim().slice(0, 24) });
  });

  // Lines: thin boxes, box borders, and ::before / ::after strokes, at least 40% of the card wide.
  [...card.querySelectorAll('*')].forEach((e) => {
    if (!shown(e) || inPlate(e) || fields.some((f) => f === e || f.contains(e)) || e.matches('input,textarea,button,[role="button"]')) return;
    const r = e.getBoundingClientRect();

    if (r.width < C.width * 0.4) return;
    const s = getComputedStyle(e);

    if (r.height <= 2.5) {
      if (!transparent(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0) add('line', r);

      return;
    }
    const seen = (w: string, c: string): boolean => parseFloat(w) > 0 && !transparent(c);

    if (seen(s.borderTopWidth, s.borderTopColor)) add('line', { top: r.top, bottom: r.top + 1, left: r.left, width: r.width });
    if (seen(s.borderBottomWidth, s.borderBottomColor)) add('line', { top: r.bottom - 1, bottom: r.bottom, left: r.left, width: r.width });
    for (const pe of ['::before', '::after']) {
      const ps = getComputedStyle(e, pe);
      const h = parseFloat(ps.height);

      if (ps.content === 'none' || ps.display === 'none' || !(h <= 2.5) || transparent(ps.backgroundColor)) continue;
      const abs = ps.position === 'absolute' || ps.position === 'fixed';
      const fromTop = abs ? ps.top !== 'auto' : pe === '::before';
      const inTop = abs ? parseFloat(ps.top) : parseFloat(s.paddingTop) + (parseFloat(ps.marginTop) || 0);
      const inBottom = abs ? parseFloat(ps.bottom) : parseFloat(s.paddingBottom) + (parseFloat(ps.marginBottom) || 0);
      const y = fromTop ? r.top + parseFloat(s.borderTopWidth) + inTop : r.bottom - parseFloat(s.borderBottomWidth) - inBottom - h;

      add('line', { top: y, bottom: y + h, left: r.left, width: r.width });
    }
  });

  // Loose text: outside plates, fields and buttons.
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const done = new Set<Element>();

  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    const el = n.parentElement;

    if (el === null || (n.textContent ?? '').trim() === '' || done.has(el) || inPlate(el) || !shown(el)) continue;
    if (el.closest('input,textarea,[contenteditable="true"]') !== null || fields.some((f) => f.contains(el)) || buttons.some((b) => b.contains(el))) continue;
    done.add(el);
    const t = textBox(el);
    const text = (el.textContent ?? '').trim();

    if (t !== null) add('text', t, { text: text.slice(0, 24), size: parseFloat(getComputedStyle(el).fontSize), short: text.length <= 2 });
  }

  // Stack the parts into bands: parts that overlap top to bottom share a band.
  parts.sort((a, b) => a.top - b.top || (b.bottom - b.top) - (a.bottom - a.top));
  interface Band { top: number; bottom: number; parts: Part[] }
  const bands: Band[] = [];

  for (const p of parts) {
    const last = bands[bands.length - 1];

    if (last !== undefined && p.top < last.bottom - 0.5) {
      last.parts.push(p);
      last.bottom = Math.max(last.bottom, p.bottom);
    } else {
      bands.push({ top: p.top, bottom: p.bottom, parts: [p] });
    }
  }
  const kindOf = (b: Band): Part['kind'] => {
    for (const k of ['field', 'row', 'line', 'button', 'text'] as const) if (b.parts.some((p) => p.kind === k)) return k;

    return 'text';
  };
  const st = bands.map((b) => {
    const texts = b.parts.filter((p) => p.kind === 'text');
    const smallText = texts.length > 0 && texts.every((p) => p.size <= 12.5);
    // A label with a small action on its line ("Shown in table … Hide all") is a label, measured to its text.
    const headed = smallText && b.parts.every((p) => p.kind === 'text' || (p.kind === 'button' && p.bottom - p.top < 26));
    const textTop = Math.min(...texts.map((p) => p.top));
    const textBottom = Math.max(...texts.map((p) => p.bottom));

    return {
      kind: headed ? 'text' : kindOf(b), top: headed ? textTop : b.top, bottom: headed ? textBottom : b.bottom,
      name: (texts[0] ?? b.parts.find((p) => p.text !== '') ?? { text: '' }).text,
      size: Math.max(0, ...texts.map((p) => p.size)), weekday: texts.some((p) => p.short), search: b.parts.some((p) => p.search),
    };
  });
  const isLabel = (i: number): boolean => {
    const s = st[i];

    if (s.kind !== 'text' || s.bottom - s.top > 16 || s.size > 12.5 || s.weekday) return false;
    const next = st[i + 1]?.kind;
    const prev = i > 0 ? st[i - 1].kind : 'top';

    if (next !== 'row' && next !== 'button') return false;

    // Under a panel's title: the title rules it, not a gap rule.
    return !(prev === 'button' && i === 1);
  };
  const isNote = (i: number): boolean => st[i].kind === 'text' && st[i].size <= 12.5 && st.slice(i + 1).every((x) => x.kind === 'text');
  const broken: GapBreak[] = [];
  const near = (rule: number, what: string, got: number, ruled: number): void => {
    const want = (options.allow ?? []).find((a) => a.what === what)?.want ?? ruled;

    if (Math.abs(got - want) > 0.6) broken.push({ rule, what, got: Math.round(got * 10) / 10, want });
  };
  const nameOf = (i: number): string => {
    if (i < 0) return 'top';

    return st[i].kind === 'line' ? 'line' : `"${st[i].name || st[i].kind}"`;
  };
  const hasField = !(options.skipField === true);
  // Rules 3, 5, 6, 7 and 9: the gap above a section label depends on what sits above it.
  const checkLabel = (i: number, what: string, gap: number): void => {
    const prev = i > 0 ? st[i - 1] : null;

    if (prev === null) {
      near(3, what, gap, T.topLabel);
    } else if (prev.kind === 'line') {
      near(panel ? 9 : 5, what, gap, panel ? T.panelLineLabel : T.lineLabel);
    } else if (prev.kind === 'field' && hasField) {
      const header = prev.top < 1;

      near(header ? 7 : 6, what, gap, header ? T.headerLabel : T.searchLabel);
    } else if (prev.kind === 'row' || prev.kind === 'button') {
      broken.push({ rule: 5, what: `no line before ${nameOf(i)}`, got: 0, want: 1 });
    }
  };

  for (let i = 0; i < st.length; i++) {
    const s = st[i];
    const prev = i > 0 ? st[i - 1] : null;
    const gap = s.top - (prev === null ? 0 : prev.bottom);
    const what = `${nameOf(i - 1)} to ${nameOf(i)}`;
    const isRow = s.kind === 'row' || s.kind === 'button';
    const prevRow = prev !== null && (prev.kind === 'row' || prev.kind === 'button');

    const labeled = s.kind === 'line' && i + 1 < st.length && isLabel(i + 1);
    const lineAbove = labeled ? { rule: 5, want: T.groupLine } : { rule: 2, want: T.plain };

    if (isLabel(i)) {
      checkLabel(i, what, gap);
    } else if (s.kind === 'line' && prevRow) {
      near(panel ? 9 : lineAbove.rule, what, gap, panel ? T.panelRowLine : lineAbove.want);
    } else if (isRow && prev !== null && prev.kind === 'line') {
      near(panel ? 9 : 2, what, gap, panel ? T.panelLineRow : T.plain);
    } else if (isRow && i > 0 && isLabel(i - 1)) {
      near(4, what, gap, T.labelRow);
    } else if (isRow && prev !== null && prev.kind === 'field' && hasField && prev.top >= 1) {
      near(prev.search ? 6 : 7, what, gap, prev.search ? T.searchRow : T.nameRow);
    } else if (isNote(i) && prev !== null && prev.kind === 'line') {
      near(8, what, gap, T.noteLine);
    } else if (isNote(i) && i > 0 && isNote(i - 1)) {
      const underTitle = i >= 2 && st[i - 2].kind === 'line';

      near(8, what, gap, underTitle ? T.noteTitle : T.noteGap);
    }
  }
  const last = st.length - 1;

  if (last >= 0 && isNote(last)) {
    const gap = C.height - st[last].bottom;

    if (gap >= 0) near(8, `${nameOf(last)} to bottom`, gap, T.noteBottom);
  }

  return broken;
};
