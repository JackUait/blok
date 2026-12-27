/**
 * The rounding check, run inside the page (CLAUDE.md "Corner rules").
 * Pure DOM. Takes a card, reads every rounded element in it and returns each corner the rules disagree with.
 * The rules themselves live in `rounding-rules.ts`; the spec installs them as `window.__blokRoundRule` first,
 * so this function stays self-contained for Playwright to ship.
 */
import type { RoundBox, RoundParent, RoundRole, RoundVerdict } from './rounding-rules';

export interface RoundOptions {
  /** What the root is. A block's content wrapper is not judged, only its parts; a toolbar takes its height like any control. */
  card: 'card' | 'inline-card' | 'dialog' | 'block' | 'toolbar' | 'hint';
  /** Elements the rules do not judge, each with a reason, as selectors matched against the element. */
  skip?: { selector: string; reason: string }[];
}

export interface RoundBreak { what: string; size: string; got: number; want: number; why: string }

declare global {
  interface Window {
    __blokRoundRule?: (box: RoundBox, parent: RoundParent | null) => RoundVerdict;
  }
}

export const checkRounding = (card: Element, options: RoundOptions): RoundBreak[] => {
  const rule = window.__blokRoundRule;

  if (rule === undefined) {
    throw new Error('install rounding-rules first');
  }
  /** A corner in px. A percentage resolves against `box`: the element's own, or a pseudo plate's. */
  const px = (value: string, box: { width: number; height: number }): number => {
    const first = value.split(' ')[0];

    if (first.endsWith('%')) {
      return (parseFloat(first) / 100) * Math.min(box.width, box.height);
    }

    return parseFloat(first) || 0;
  };
  const radiiOf = (el: Element, pseudo?: string, plate?: { width: number; height: number }): [number, number, number, number] => {
    const cs = getComputedStyle(el, pseudo);
    const box = plate ?? el.getBoundingClientRect();

    return [px(cs.borderTopLeftRadius, box), px(cs.borderTopRightRadius, box), px(cs.borderBottomRightRadius, box), px(cs.borderBottomLeftRadius, box)];
  };
  const painted = (el: Element, pseudo: string): number => {
    const cs = getComputedStyle(el, pseudo);

    if (cs.content === '' || cs.content === 'none' || cs.display === 'none') {
      return 0;
    }

    return Math.max(...radiiOf(el, pseudo));
  };
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);

    if (r.width === 0 || r.height === 0 || cs.display === 'none' || cs.visibility === 'hidden') {
      return false;
    }
    // Chrome faded out at rest (opacity 0 on it or an ancestor) is not on screen,
    // and neither is a part a scrolling ancestor clips away entirely.
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;

    for (let e: Element | null = el; e !== null; e = e.parentElement) {
      const ecs = getComputedStyle(e);

      if (ecs.opacity === '0') {
        return false;
      }
      if (e !== el && (ecs.overflowX !== 'visible' || ecs.overflowY !== 'visible')) {
        const er = e.getBoundingClientRect();

        left = Math.max(left, er.left);
        top = Math.max(top, er.top);
        right = Math.min(right, er.right);
        bottom = Math.min(bottom, er.bottom);
      }
      if (e === card) {
        break;
      }
    }

    return right - left > 0.5 && bottom - top > 0.5;
  };
  /** A painted pseudo-element's own box and corners, or null. Its size falls back to the host's when it is not in px. */
  const pseudoBox = (el: Element, pseudo: string): { width: number; height: number; radii: [number, number, number, number] } | null => {
    if (painted(el, pseudo) === 0) {
      return null;
    }
    const cs = getComputedStyle(el, pseudo);
    const host = el.getBoundingClientRect();
    const w = parseFloat(cs.width);
    const h = parseFloat(cs.height);
    const size = { width: Number.isFinite(w) && w > 0 ? w : host.width, height: Number.isFinite(h) && h > 0 ? h : host.height };

    return { ...size, radii: radiiOf(el, pseudo, size) };
  };
  const name = (el: Element): string => {
    const id = el.getAttribute('data-blok-testid');

    if (id !== null) {
      return id;
    }
    const attr = Array.from(el.attributes).find((a) => a.name.startsWith('data-blok-'));

    if (attr !== undefined) {
      return attr.name.replace('data-blok-', '') + (attr.value !== '' && attr.value.length < 24 && attr.value !== 'true' ? `=${attr.value}` : '');
    }

    const base = el.getAttribute('role') ?? el.tagName.toLowerCase();

    return el.classList.length > 0 ? `${base}.${el.classList[0]}` : base;
  };
  const roleOf = (el: Element): RoundRole => {
    // Rule 7: a selected or flashing block (and the block navigation has focused) is tinted with a flat 4, whatever its size.
    if (el.matches('[data-blok-navigation-focused="true"], [data-blok-selected="true"] > [data-blok-element-content], [data-blok-element-content][data-blok-flash]')) {
      return 'selection';
    }
    // Same scope as preflight's mark rule.
    if (el.matches(':where([data-blok-interface], [data-blok-popover]) mark')) {
      return 'mark';
    }
    if (el.matches('[data-blok-block-fill]')) {
      return 'block-fill';
    }
    if (el.matches('[data-blok-database-table-cell-anchor], [data-blok-database-table-range-edge], [data-blok-table-selection-overlay]')) {
      return 'cell-selection';
    }
    // A toolbox preview draws its checkboxes as plain spans.
    if (el.matches('input[type=checkbox], [role=checkbox], [data-blok-database-checkbox], [data-blok-preview] [data-checkbox]')) {
      return 'checkbox';
    }
    if (el.matches('[data-blok-field], textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])')) {
      return 'field';
    }
    // A box drawn around its own text input or textarea is the field the user sees.
    const input = el.querySelector(':scope > textarea, :scope > input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden])');

    const box = el.getBoundingClientRect();
    const fill = input?.getBoundingClientRect();

    // It holds its input and maybe an icon, never another control (a checkbox row with an editable label is a row).
    const controls = el.querySelectorAll('input, textarea, button, select, [role=button], [contenteditable=true]').length;

    if (fill !== undefined && controls === 1 && fill.width >= box.width * 0.6 && fill.height >= box.height * 0.5) {
      return 'field';
    }
    // The tabs block's frame is the card that holds the open tab's content.
    if (el.matches('[data-blok-tabs-panels]')) {
      return 'tabs';
    }
    // On a phone sheet a run of rows is one card, and a tile is a card of its own.
    if (el.matches('[data-blok-popover-sheet-row]')) {
      return 'other';
    }
    const isRow = el.matches('[role=menuitem], [role=option], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [data-blok-popover-item]')
      // A toast's stacking mark ends in "item", but the toast is a card.
      || Array.from(el.attributes).some((a) => /^data-blok-[a-z-]*(option|item|row|result)$/.test(a.name) && a.name !== 'data-blok-toast-item');

    return isRow ? 'row' : 'other';
  };
  const skips = options.skip ?? [];
  const wanted = new Map<Element, number>();
  const pills = new Set<Element>();
  const breaks: RoundBreak[] = [];
  const elements = [card, ...Array.from(card.querySelectorAll('*'))].filter(visible);

  const parentOf = (el: Element, rect: DOMRect): RoundParent | null => {
    for (let a = el.parentElement; a !== null && el !== card; a = a.parentElement) {
      const r = wanted.get(a);

      if (r !== undefined && r > 0 && !pills.has(a)) {
        const ar = a.getBoundingClientRect();
        const acs = getComputedStyle(a);

        // The corner at the parent's padding edge: its own radius minus its border.
        return {
          radius: Math.max(0, r - Math.max(parseFloat(acs.borderTopWidth), parseFloat(acs.borderLeftWidth))),
          insets: [
            rect.left - ar.left - parseFloat(acs.borderLeftWidth),
            ar.right - parseFloat(acs.borderRightWidth) - rect.right,
            rect.top - ar.top - parseFloat(acs.borderTopWidth),
            ar.bottom - parseFloat(acs.borderBottomWidth) - rect.bottom,
          ],
        };
      }
      if (a === card) {
        break;
      }
    }

    return null;
  };
  const judge = (el: Element) => {
    const radii = radiiOf(el);
    const pseudo = Math.max(painted(el, '::before'), painted(el, '::after'));
    const rect = el.getBoundingClientRect();
    const parent = parentOf(el, rect);
    // A floating toolbar or bar takes its height (Notion's 28px code toolbar is 6), so only cards get a card role.
    const rootRole: RoundRole = options.card === 'toolbar' || options.card === 'block' ? 'other' : options.card;
    const role: RoundRole = el === card && options.card !== 'block' ? rootRole : roleOf(el);

    return { radii, pseudo, own: Math.max(...radii), rect, parent, role, verdict: rule({ width: rect.width, height: rect.height, radii, pseudo, role }, parent) };
  };
  // Repeated parts (same kind, same short side) anywhere in the card share one corner: the smallest any of them gets.
  const signature = (el: Element): string => {
    const r = el.getBoundingClientRect();
    const attrs = Array.from(el.attributes).map((at) => at.name).filter((n) => n.startsWith('data-blok-') || n === 'role').sort();

    // Same kind and same short side: a row of words of different lengths is still one group.
    // A part with no data attribute is told apart by its first class, and a bare one by the nearest
    // ancestor that has a kind, so two toolbars' plain buttons never merge into one group.
    const own = attrs.length > 0 ? attrs.join(',') : (el.classList[0] ?? '');
    let kind = own;

    for (let a = el.parentElement; kind === '' && a !== null; a = a.parentElement) {
      const named = Array.from(a.attributes).find((at) => at.name.startsWith('data-blok-'));

      kind = a.classList[0] ?? (named === undefined ? '' : `in:${named.name}`);
    }

    return `${el.tagName}|${kind}|${Math.round(Math.min(r.width, r.height))}`;
  };
  const bySignature = new Map<string, Element[]>();

  for (const el of elements) {
    if (el === card) {
      continue;
    }
    const sig = signature(el);
    const list = bySignature.get(sig);

    if (list === undefined) {
      bySignature.set(sig, [el]);
    } else {
      list.push(el);
    }
  }
  const likeCount = (el: Element): number => (el === card ? 1 : bySignature.get(signature(el))?.length ?? 1);

  /** The corner a repeated kind shares so far: the smallest seen, or null once any of them wants none. */
  const shareMin = (seen: number | null | undefined, expected: number): number | null => {
    if (seen === undefined) {
      return expected;
    }

    return seen === null ? null : Math.min(seen, expected);
  };
  /**
   * Rule 7: the selection plate that hugs a picture or player shares the frame's centre,
   * so its corner is the frame's corner plus the gap between them.
   */
  const huggedPlate = (el: Element, plate: { width: number }): RoundVerdict | null => {
    if (!el.matches('[data-blok-plate-hug]')) {
      return null;
    }
    let frame = { width: 0, radius: 0 };

    for (const inner of Array.from(el.querySelectorAll('*'))) {
      const box = inner.getBoundingClientRect();
      const radius = radiiOf(inner)[0];

      if (radius > 0 && box.height >= 16 && visible(inner) && box.width > frame.width) {
        frame = { width: box.width, radius };
      }
    }
    if (frame.width === 0) {
      return null;
    }
    const gap = (plate.width - frame.width) / 2;

    return { expected: Math.round((frame.radius + gap) * 100) / 100, why: `hugged frame ${frame.radius} + gap ${gap}` };
  };
  /** Records a break for each painted pseudo-element plate on `el` whose corner disagrees with the rules. */
  const judgePlates = (el: Element, role: RoundRole, rect: DOMRect, parent: RoundParent | null, want: number | null): void => {
    // A plate drawn on a pseudo-element is judged on its own box, with its host's role.
    const plateRole: RoundRole = role === 'card' || role === 'inline-card' || role === 'dialog' || role === 'tabs' ? 'other' : role;

    for (const part of ['::before', '::after']) {
      const plate = pseudoBox(el, part);

      if (plate === null) {
        continue;
      }
      const hugged = part === '::after' ? huggedPlate(el, plate) : null;

      if (hugged !== null) {
        const got = Math.max(...plate.radii);

        breaks.push(...(hugged.expected !== null && Math.abs(got - hugged.expected) > 0.5
          ? [{ what: `${name(el)}${part}`, size: `${Math.round(plate.width)}×${Math.round(plate.height)}`, got: Math.round(got * 100) / 100, want: hugged.expected, why: hugged.why }]
          : []));
        continue;
      }
      const plateVerdict = rule({ ...plate, pseudo: 0, role: plateRole }, parent);
      const plateWant = plate.width === rect.width && plate.height === rect.height ? (want ?? plateVerdict.expected) : plateVerdict.expected;
      const got = Math.max(...plate.radii);

      if (plateWant !== null && Math.abs(got - plateWant) > 0.5) {
        breaks.push({ what: `${name(el)}${part}`, size: `${Math.round(plate.width)}×${Math.round(plate.height)}`, got: Math.round(got * 100) / 100, want: plateWant, why: plateVerdict.why });
      }
    }
  };
  /** Judges one element in a pass: records its wanted corner, folds it into `mins`, and on `emit` records its breaks. */
  const visit = (el: Element, common: Map<string, number | null>, mins: Map<string, number | null>, emit: boolean): void => {
    if (el !== card && skips.some((sk) => el.matches(sk.selector))) {
      return;
    }
    if (el === card && options.card === 'block') {
      wanted.set(el, 0);

      return;
    }
    if (el !== card && Math.max(...radiiOf(el)) === 0 && painted(el, '::before') === 0 && painted(el, '::after') === 0) {
      return;
    }
    const { own, rect, parent, role, verdict } = judge(el);

    if (verdict.expected === null) {
      wanted.set(el, own);
      if (verdict.why === 'pill') {
        pills.add(el);
      }
      // A square host read as a pill only through one pseudo plate (a drop line on a holder) still has each plate judged.
      if (emit && own === 0) {
        judgePlates(el, role, rect, parent, null);
      }

      return;
    }
    const sig = el === card ? '' : signature(el);
    let want = verdict.expected;
    let why = verdict.why;

    if (likeCount(el) > 1) {
      mins.set(sig, shareMin(mins.get(sig), verdict.expected));
      const shared = common.get(sig);

      if (shared !== undefined && shared !== null && shared !== verdict.expected) {
        want = shared;
        why = `${verdict.why}, shared with ${likeCount(el) - 1} like parts`;
      }
    }
    wanted.set(el, want);
    if (!emit) {
      return;
    }
    const size = `${Math.round(rect.width)}×${Math.round(rect.height)}`;

    if (own > 0 && Math.abs(own - want) > 0.5) {
      breaks.push({ what: name(el), size, got: Math.round(own * 100) / 100, want, why });
    }
    judgePlates(el, role, rect, parent, want);
  };

  /** One pass over the card. `common` holds the corner each repeated kind shares; null means none yet. */
  const pass = (common: Map<string, number | null>, emit: boolean): Map<string, number | null> => {
    const mins = new Map<string, number | null>();

    wanted.clear();
    pills.clear();
    for (const el of elements) {
      visit(el, common, mins, emit);
    }

    return mins;
  };

  // Shared corners feed back into nesting, so settle them before judging.
  let common = new Map<string, number | null>();

  for (let round = 0; round < 4; round++) {
    const next = pass(common, false);
    const same = next.size === common.size && Array.from(next).every(([k, v]) => common.get(k) === v);

    common = next;
    if (same) {
      break;
    }
  }
  pass(common, true);

  return breaks;
};

/**
 * Makes every hover, keyboard-focus, focus and selected rule also match a lab attribute, so one attribute
 * turns that highlight on everywhere at once. Radii set only in those states are then judged too.
 */
export const installHighlights = (): number => {
  const win = window as unknown as { __blokHighlightsOn?: boolean };

  if (win.__blokHighlightsOn === true) {
    return 0;
  }
  win.__blokHighlightsOn = true;
  const subs: [RegExp, string][] = [
    [/:hover(?![\w-])/g, ':is(:hover,[data-round-hover])'],
    [/\[data-blok-focused(=(["']?)true\2)?\]/g, ':is($&,[data-round-hover])'],
    [/\[data-blok-force-hover\]/g, ':is($&,[data-round-hover])'],
    [/:focus-visible(?![\w-])/g, ':is(:focus-visible,[data-round-focus])'],
    [/:focus-within(?![\w-])/g, ':is(:focus-within,:has([data-round-focus]))'],
    [/:focus(?![\w-])/g, ':is(:focus,[data-round-focus])'],
    [/\[(aria-(?:selected|pressed|checked|current)|data-blok-popover-item-active)(=(["']?)true\3)?\]/g, ':is($&,[data-round-sel])'],
  ];
  let count = 0;
  const rewrite = (selector: string): string => subs.reduce((next, [re, to]) => next.replace(re, to), selector);
  const walk = (rules: CSSRuleList): void => {
    for (const r of Array.from(rules)) {
      const before = r instanceof CSSStyleRule ? r.selectorText : '';
      const next = rewrite(before);

      if (r instanceof CSSStyleRule && next !== before) {
        r.selectorText = next;
        count += r.selectorText !== before ? 1 : 0;
      }
      if ('cssRules' in r) {
        walk((r as CSSGroupingRule).cssRules);
      }
    }
  };

  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // A cross-origin sheet has no readable rules; it carries no Blok styles.
    }
  }

  return count;
};

/** Turns every highlight state on (true) or off (false) inside the card. */
export const setHighlights = (card: Element, on: boolean): void => {
  for (const a of ['data-round-hover', 'data-round-focus', 'data-round-sel']) {
    document.querySelectorAll(`[${a}]`).forEach((e) => e.removeAttribute(a));
  }
  if (!on) {
    return;
  }
  const all = [card, ...Array.from(card.querySelectorAll('*'))];
  const focusable = (el: Element): boolean => el instanceof HTMLElement
    && (el.tabIndex >= 0 || el.isContentEditable || el.matches('[role=menuitem],[role=option],[role=tab],[role=switch],[role=checkbox],[role=menuitemcheckbox],[role=menuitemradio],[data-blok-popover-item]'))
    && !(el as HTMLButtonElement).disabled;

  for (const el of all) {
    el.setAttribute('data-round-hover', '');
    if (focusable(el)) {
      el.setAttribute('data-round-focus', '');
    }
    if (focusable(el) || el.hasAttribute('aria-selected') || el.hasAttribute('aria-pressed') || el.hasAttribute('aria-checked') || el.hasAttribute('aria-current')) {
      el.setAttribute('data-round-sel', '');
    }
  }
};
