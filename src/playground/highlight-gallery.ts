/**
 * Playground page for the highlight rules: selection plate, its corners and parts, the text column, lasso,
 * text selection, hover, drag and drop, database cell selection, jumps.
 * Every specimen is a real Blok editor. Colors, corners and plate edges are read back from the page,
 * so the page shows whatever the stylesheet does today.
 */
import type { OutputBlockData } from '@/types/data-formats/output-data';

import { DATA_ATTR } from '../components/constants/data-attributes';
import { PREVIEW_STYLES } from '../components/modules/drag/utils/drag.constants';
import { DropParentTint } from '../components/modules/drag/utils/DropParentTint';

/** The slice of a Blok instance the page drives. */
export interface HighlightEditor {
  blocks: { scrollToBlock?: (id: string, options?: { select?: boolean }) => void };
  selection: { setFakeBackground: () => void; removeFakeBackground: () => void };
}

/** Mounts an editor with these blocks into the holder, read-only unless told; resolves with the editor. */
export type MountHighlightEditor = (holder: HTMLElement, blocks: OutputBlockData[], options?: { readOnly: boolean }) => Promise<HighlightEditor>;

export interface HighlightGalleryHandle {
  refresh: () => void;
}

export const HIGHLIGHT_SECTIONS = [
  'Selection plate',
  'Plate corners',
  'Text column',
  'Picture plates',
  'Plate parts',
  'Page link plate',
  'Lasso',
  'Text selection',
  'Hover',
  'Only the innermost controls',
  'Drag and drop',
  'Database cell selection',
  'Jump to a block',
  'Notion reference',
  'Tokens',
] as const;

type SectionTitle = typeof HIGHLIGHT_SECTIONS[number];

export const HIGHLIGHT_TOKENS = [
  '--blok-blue-fill-selection-overlay',
  '--blok-blue-fill-text-selection-overlay',
  '--blok-gray-fill-soft-overlay',
  '--blok-fill-selection-inactive-overlay',
  '--blok-radius-selection',
  '--blok-fill-hover-overlay',
  '--blok-blue-line-drop',
  '--blok-line-strong',
  '--blok-dnd-drop-indicator-thickness',
  '--blok-blue-fill-hover-overlay',
  '--blok-dnd-drop-indicator-overhang',
  '--blok-dnd-drop-indicator-side-offset',
  '--blok-frame-inset',
  '--blok-radius-cell-selection',
];

/** Notion's looks for highlights Blok does not draw yet. Measured 2026-12-15. */
export const NOTION_REFERENCE: Array<{ what: string; look: string; color?: string }> = [
  { what: 'Comment, at rest', look: 'yellow fill 0.12, 2px underline 0.35', color: 'rgba(255, 203, 0, 0.12)' },
  { what: 'Comment, hovered or open', look: 'yellow fill 0.24, solid underline', color: 'rgba(255, 203, 0, 0.24)' },
  { what: 'Two comments overlap', look: '0.36; with one open 0.48; resolved shows nothing', color: 'rgba(255, 203, 0, 0.36)' },
  { what: 'Synced block', look: '2px border rgb(243, 221, 203), dark rgb(83, 54, 31), corner 6, only while the caret is inside', color: 'rgb(243, 221, 203)' },
  { what: 'Find, every match', look: 'rgba(255, 205, 56, 0.4), dark #444137', color: 'rgba(255, 205, 56, 0.4)' },
  { what: 'Find, current match', look: 'rgba(255, 205, 56, 0.9), black text, 2px outline, corner 4', color: 'rgba(255, 205, 56, 0.9)' },
  { what: 'Simple table cell or range', look: '2px ring rgb(39, 131, 222), corner 2, no fill', color: 'rgb(39, 131, 222)' },
  { what: 'Page mention, hovered', look: 'rgba(148, 148, 148, 0.15) and a 3px spread', color: 'rgba(148, 148, 148, 0.15)' },
];

export const formatPx = (px: number): string => String(Math.round(px * 100) / 100);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);

  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }

  return node;
};

const isClear = (color: string): boolean => color === '' || color === 'transparent' || /^rgba\(.*,\s*0\)$/.test(color);

const hasRules = (rule: CSSRule): rule is CSSRule & { cssRules: CSSRuleList } => 'cssRules' in rule;

const rulesOf = (sheet: CSSStyleSheet): CSSRule[] => {
  try {
    return [...sheet.cssRules];
  } catch {
    // A cross-origin sheet hides its rules.
    return [];
  }
};

/**
 * A token's light and dark values as Blok's stylesheets declare them on editor roots.
 * Read from the rules, not a probe: the playground's dark mode sets data-blok-theme on <html>,
 * which every nested probe would inherit. The last declaration wins, as in the cascade.
 */
type ThemeValues = { light: string | null; dark: string | null };

/** The theme a declaration on an editor root belongs to, or null when it is not a palette declaration. */
const themeOf = (rule: CSSStyleRule, darkMedia: boolean): keyof ThemeValues | null => {
  if (!rule.selectorText.includes('[data-blok-interface]') || rule.selectorText.includes('data-blok-contrast')) {
    return null;
  }
  // `:not([data-blok-theme="dark"])` names the theme it excludes, so read only what is left.
  const selector = rule.selectorText.replace(/:not\([^()]*\)/g, '');

  if (darkMedia || selector.includes('data-blok-theme="dark"')) {
    return 'dark';
  }

  return selector.includes('data-blok-theme') ? null : 'light';
};

const isDarkMedia = (rule: CSSRule): boolean => rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-color-scheme: dark');

export const themeValues = (token: string, sheets: CSSStyleSheet[]): ThemeValues => {
  const found: ThemeValues = { light: null, dark: null };
  const walk = (rules: CSSRule[], darkMedia: boolean): void => {
    for (const rule of rules) {
      const value = rule instanceof CSSStyleRule ? rule.style.getPropertyValue(token).trim() : '';
      const theme = rule instanceof CSSStyleRule && value !== '' ? themeOf(rule, darkMedia) : null;

      if (theme !== null) {
        found[theme] = value;
      }
      if (hasRules(rule)) {
        walk([...rule.cssRules], darkMedia || isDarkMedia(rule));
      }
    }
  };

  sheets.forEach((sheet) => walk(rulesOf(sheet), false));

  return found;
};

/** A box in viewport px. */
export interface Box { left: number; top: number; right: number; bottom: number }

interface Layer { host: HTMLElement; style: CSSStyleDeclaration }

const positioned = (node: HTMLElement): HTMLElement => {
  const parent = node.parentElement;

  if (getComputedStyle(node).position !== 'static' || parent === null) {
    return node;
  }

  return positioned(parent);
};

/**
 * The pseudo-element that paints a selected block's plate: the first painted ::after or ::before on the
 * content element, then on the holder. Lanes move the plate between them, so both are read.
 */
export const plateLayer = (holder: HTMLElement): Layer | null => {
  const content = holder.querySelector<HTMLElement>(`:scope > [${DATA_ATTR.elementContent}]`);
  const hosts = content === null ? [holder] : [content, holder];

  const layers = hosts.flatMap((host) => ['::after', '::before'].map((pseudo) => ({ host, style: getComputedStyle(host, pseudo) })));

  return layers.find(({ style }) => style.content !== 'none' && style.display !== 'none' && !isClear(style.backgroundColor)) ?? null;
};

/** Where an absolute pseudo-element sits, from its computed offsets. getBoundingClientRect cannot see it. */
export const layerBox = ({ host, style }: Layer): Box => {
  const block = positioned(host);
  const rect = block.getBoundingClientRect();
  const own = getComputedStyle(block);
  const left = rect.left + (parseFloat(own.borderLeftWidth) || 0);
  const top = rect.top + (parseFloat(own.borderTopWidth) || 0);
  const innerWidth = rect.width - (parseFloat(own.borderLeftWidth) || 0) - (parseFloat(own.borderRightWidth) || 0);
  const innerHeight = rect.height - (parseFloat(own.borderTopWidth) || 0) - (parseFloat(own.borderBottomWidth) || 0);
  const offset = (side: string): number => parseFloat(style.getPropertyValue(side)) || 0;
  const width = parseFloat(style.width);
  const height = parseFloat(style.height);
  const boxLeft = left + offset('left');
  const boxTop = top + offset('top');

  return {
    left: boxLeft,
    top: boxTop,
    right: Number.isFinite(width) ? boxLeft + width : left + innerWidth - offset('right'),
    bottom: Number.isFinite(height) ? boxTop + height : top + innerHeight - offset('bottom'),
  };
};

const holderSelector = `[${DATA_ATTR.element}]`;

const holderOf = (stage: HTMLElement, id: string): HTMLElement | null => stage.querySelector<HTMLElement>(`[${DATA_ATTR.id}="${id}"]`);

const contentOf = (holder: HTMLElement): HTMLElement => holder.querySelector<HTMLElement>(`:scope > [${DATA_ATTR.elementContent}]`) ?? holder;

const p = (id: string, text: string, parent?: string): OutputBlockData => ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const li = (id: string, style: string, text: string, parent?: string): OutputBlockData => ({ id, type: 'list', data: { text, style, checked: false }, ...(parent === undefined ? {} : { parent }) });

const PLATE_BLOCKS: OutputBlockData[] = [
  p('s1', 'A paragraph.'),
  { id: 's2', type: 'header', data: { text: 'A heading', level: 2 } },
  li('s3', 'unordered', 'A bullet'),
  li('s4', 'unordered', 'The next bullet'),
  li('s5', 'ordered', 'A numbered item'),
  li('s6', 'checklist', 'A to-do'),
  { id: 's7', type: 'callout', data: { emoji: '💡' }, content: ['s7a'] },
  p('s7a', 'A callout with a line inside.', 's7'),
  { id: 's8', type: 'code', data: { code: 'const plate = 0.14;', language: 'javascript' } },
  { id: 's9', type: 'image', data: { url: '/samples/soundhelix-song-1-cover.png', caption: 'An image' } },
  { id: 's10', type: 'table', data: { withHeadings: true, content: [['Kind', 'Look'], ['Plate', 'Over the block']] } },
  { id: 's11', type: 'toggle', data: { text: 'A toggle with children', isOpen: true }, content: ['s11a', 's11b'] },
  li('s11a', 'unordered', 'A bullet in the toggle', 's11'),
  p('s11b', 'A line in the toggle.', 's11'),
  { ...p('s12', 'A paragraph with a child'), content: ['s12a'] },
  p('s12a', 'Its child.', 's12'),
];

/** The blocks "Select some" lassos: a list run, so the 1px list edges show. */
const SOME = ['s3', 's6'];

const HOVER_BLOCKS: OutputBlockData[] = [
  { id: 'h1', type: 'page', data: { pageId: 'hl-1', cache: { title: 'A page link' } } },
  { id: 'h2', type: 'file', data: { url: '/samples/release-notes.txt', fileName: 'release-notes.txt', size: 2048, mimeType: 'text/plain' } },
  { id: 'h3', type: 'bookmark', data: { url: 'https://github.com/jackuait/blok', title: 'Blok', description: 'A block editor.', domain: 'github.com' } },
  { id: 'h4', type: 'table_of_contents', data: {} },
  { id: 'h5', type: 'header', data: { text: 'A heading the contents lists', level: 2 } },
  { id: 'h6', type: 'toggle', data: { text: 'Hover the toggle arrow' } },
  li('h7', 'checklist', 'Hover the empty to-do box'),
  p('h8', 'A mention of <a data-blok-page-id="hl-1">a page</a> in a line.'),
  p('h9', 'A plain paragraph: hovering it shows only the gutter.'),
];

const DRAG_BLOCKS: OutputBlockData[] = [
  p('d1', 'The drop line sits under this block.'),
  p('d2', 'The next block.'),
  li('d3', 'unordered', 'A list drop line starts at the marker'),
  li('d4', 'unordered', 'The next bullet'),
  p('d5', 'A side bar marks a column drop.'),
  { id: 'd7', type: 'toggle', data: { text: 'An empty toggle takes a drop with the fill alone', isOpen: true } },
  { id: 'd6', type: 'callout', data: { emoji: '📌' }, content: ['d6a'] },
  p('d6a', 'The container a side drop lands in takes a tint.', 'd6'),
];

const SAMPLE_PNG = '/samples/soundhelix-song-1-cover.png';

const CORNER_BLOCKS: OutputBlockData[] = [
  { id: 'c1', type: 'callout', data: { emoji: '💡' }, content: ['c1a'] },
  p('c1a', 'A callout: its card is the frame.', 'c1'),
  { id: 'c2', type: 'code', data: { code: 'const corner = frame + gap;', language: 'javascript' } },
  { id: 'c3', type: 'image', data: { url: SAMPLE_PNG, caption: '', size: 'full' } },
  { id: 'c4', type: 'tabs', data: {}, content: ['c4t'] },
  { id: 'c4t', type: 'tab', data: { title: 'A tab' }, parent: 'c4', content: ['c4p'] },
  p('c4p', 'A line inside the tab.', 'c4t'),
  { id: 'c5', type: 'table', data: { withHeadings: true, content: [['Plate', 'Corner'], ['A table', 'Its grid']] } },
  p('c6', 'A paragraph has no frame.'),
  { id: 'c7', type: 'bookmark', data: { url: 'https://github.com/jackuait/blok', title: 'Blok', description: 'A bookmark keeps the flat corner.', domain: 'github.com' } },
  { id: 'c8', type: 'audio', data: { url: '/samples/soundhelix-song-1.mp3', title: 'SoundHelix Song 1', artist: 'SoundHelix' } },
];

const CORNER_IDS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];

const PICTURE_BLOCKS: OutputBlockData[] = [
  { id: 'pp1', type: 'image', data: { url: SAMPLE_PNG, caption: 'A narrow picture', size: 'sm' } },
  { id: 'pp2', type: 'video', data: { url: '/samples/sintel.mp4', caption: 'A narrow video', width: 50 } },
];

/** A database with a table view: rows, columns and an id prefix of its own. */
const database = (id: string, columns: string[], rows: string[][]): OutputBlockData[] => [
  {
    id,
    type: 'database',
    data: {
      title: 'Tasks',
      schema: columns.map((name, index) => ({ id: `${id}-c${index}`, name, type: index === 0 ? 'title' : 'text', position: `a${index}` })),
      views: [{ id: `${id}-v`, name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: `${id}-v`,
    },
    content: rows.map((_, index) => `${id}-r${index}`),
  },
  ...rows.map((cells, index): OutputBlockData => ({
    id: `${id}-r${index}`,
    type: 'database-row',
    parent: id,
    data: { position: `a${index}`, properties: Object.fromEntries(cells.map((text, column) => [`${id}-c${column}`, text])) },
  })),
];

const PAGE_LINK_BLOCKS: OutputBlockData[] = [
  p('pl0', 'The line above the link.'),
  { id: 'pl1', type: 'page-link', data: { pageId: 'hl-1' } },
  p('pl2', 'The line below it.'),
];

/** Every ⋮⋮ a block or a part inside it can show. */
const HANDLES: Array<{ selector: string; name: string }> = [
  { selector: '[data-blok-testid="settings-toggler"]', name: 'the block\'s' },
  { selector: '[data-blok-database-table-row-handle]', name: 'the row\'s' },
  { selector: '[data-blok-database-list-row-handle]', name: 'the row\'s' },
];

const px = (value: string): number => parseFloat(value) || 0;

type Cell = string | number;

/** A two-or-more column readout table; numbers are shown as px values. */
const fillTable = (table: HTMLTableElement, head: string[], rows: Cell[][]): void => {
  const top = el('tr');

  top.append(...head.map((label) => el('th', undefined, label)));
  table.replaceChildren(top, ...rows.map((row) => {
    const line = el('tr');

    line.append(...row.map((value, index) => el('td', index === 0 ? undefined : 'gg-num', typeof value === 'number' ? formatPx(value) : value)));

    return line;
  }));
};

const readoutTable = (label: string): HTMLTableElement => {
  const table = el('table', 'gg-table hg-table');

  table.setAttribute('aria-label', label);

  return table;
};

const width = (box: Box): number => box.right - box.left;

const height = (box: Box): number => box.bottom - box.top;

const asBox = (rect: DOMRect): Box => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });

interface PlateRead { part: HTMLElement | null; box: Box; corner: number }

const PART_SELECTOR = [
  `:scope > [${DATA_ATTR.plateParts}] > [${DATA_ATTR.platePart}]`,
  `:scope > [${DATA_ATTR.plateParts}] > [${DATA_ATTR.plateParts}] > [${DATA_ATTR.platePart}]`,
].join(', ');

/** A selected block's plates as drawn: one ::after over its content, or one per plate part. */
export const platesOf = (holder: HTMLElement): PlateRead[] => {
  const content = contentOf(holder);
  const parts = [...content.querySelectorAll<HTMLElement>(PART_SELECTOR)].filter((part) => part.getBoundingClientRect().height > 0);
  const hosts = parts.length > 0 ? parts : [content];

  return hosts.flatMap((host) => {
    const after = getComputedStyle(host, '::after');

    if (after.content === 'none' || after.display === 'none' || isClear(after.backgroundColor)) {
      return [];
    }
    const rect = host.getBoundingClientRect();

    return [{
      part: parts.length > 0 ? host : null,
      box: { left: rect.left + px(after.left), top: rect.top + px(after.top), right: rect.right - px(after.right), bottom: rect.bottom - px(after.bottom) },
      corner: px(after.borderTopLeftRadius),
    }];
  });
};

const MEDIA = ['IMG', 'VIDEO', 'IFRAME', 'CANVAS', 'PICTURE'];

/** Drawn on screen: a picture, a fill, a line, a shadow, or a rounded clip around a picture. */
const isDrawn = (node: Element, style: CSSStyleDeclaration): boolean => MEDIA.includes(node.tagName)
  || !isClear(style.backgroundColor)
  || (px(style.borderTopWidth) > 0 && !isClear(style.borderTopColor))
  || style.boxShadow !== 'none'
  || (style.overflow !== 'visible' && node.querySelector('img, video, iframe, canvas, picture') !== null);

/**
 * A block's frame: the widest drawn box with a corner in it that spans the plate, both sides within
 * `reach` of the plate's sides. Child blocks are left out.
 */
export const frameIn = (root: HTMLElement, holder: HTMLElement, plate: Box, reach: number): { box: Box; corner: number } | null => [...root.querySelectorAll('*')]
  .flatMap((node) => {
    const style = getComputedStyle(node);
    // The widest corner: an open-top frame (tabs) rounds only its bottom.
    const corner = Math.max(px(style.borderTopLeftRadius), px(style.borderTopRightRadius), px(style.borderBottomRightRadius), px(style.borderBottomLeftRadius));
    const rect = node.getBoundingClientRect();
    const spans = [rect.left - plate.left, plate.right - rect.right].every((gap) => gap >= -0.5 && gap <= reach);

    return node.closest(holderSelector) !== holder || corner <= 0 || rect.height < 16 || !spans || style.visibility === 'hidden' || !isDrawn(node, style)
      ? []
      : [{ box: asBox(rect), corner }];
  })
  .reduce<{ box: Box; corner: number } | null>((best, frame) => (best === null || width(frame.box) > width(best.box) ? frame : best), null);

/** Where an absolute pseudo-element of a holder sits, with its transform. */
const pseudoBox = (holder: HTMLElement, pseudo: '::before' | '::after'): Box | null => {
  const style = getComputedStyle(holder, pseudo);

  if (style.content === 'none' || style.display === 'none') {
    return null;
  }
  const rect = holder.getBoundingClientRect();
  const shift = style.transform === 'none' || style.transform === '' ? { m41: 0, m42: 0 } : new DOMMatrix(style.transform);
  const left = rect.left + px(style.left) + shift.m41;
  const top = rect.top + px(style.top) + shift.m42;

  return { left, top, right: left + px(style.width), bottom: top + px(style.height) };
};

/** Shown to the eye: laid out, not hidden and not faded out. */
const isShown = (node: Element): boolean => node.getBoundingClientRect().width > 0
  && (typeof node.checkVisibility !== 'function' || node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));

const center = (node: Element): { x: number; y: number } => {
  const rect = node.getBoundingClientRect();

  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};

const pointer = (target: EventTarget, type: string, at: { x: number; y: number }): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerType: 'mouse', isPrimary: true }));
};

/** A range drag across database cells, the way a pointer does it: the grid reads the cell under each move. */
const dragCells = (from: HTMLElement, to: HTMLElement): void => {
  from.scrollIntoView({ block: 'center' });
  pointer(from, 'pointerdown', center(from));
  pointer(document, 'pointermove', center(to));
  pointer(document, 'pointerup', center(to));
};

const JUMP_BLOCKS: OutputBlockData[] = [
  p('j1', 'A link to a block scrolls to it and selects it.'),
  p('j2', 'The page above stays where it was.'),
  p('j3', 'This is the block the button jumps to.'),
];

const section = (root: HTMLElement, title: SectionTitle, text: string): HTMLElement => {
  const node = el('section', 'gg-section');
  const heading = el('h2', 'gg-title', title);

  // A named region, so tests and screen readers find each kind by its heading.
  heading.id = `hg-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  node.setAttribute('aria-labelledby', heading.id);
  node.append(heading, el('p', 'gg-text', text));
  root.append(node);

  return node;
};

const button = (label: string, onClick: () => void): HTMLButtonElement => {
  const node = el('button', 'hg-btn', label);

  node.type = 'button';
  node.addEventListener('click', onClick);

  return node;
};

const swatch = (color: string, label: string): HTMLElement => {
  const node = el('span', 'hg-swatch');
  const chip = el('span', 'hg-swatch__chip');

  chip.style.backgroundColor = color;
  node.append(chip, el('span', 'hg-swatch__label', label));

  return node;
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const mouse = (type: string, x: number, y: number): void => {
  const target = document.elementFromPoint(x, y) ?? document.body;

  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1 });

  // A constructed event's pageX/Y leave out the scroll; the lasso reads them, so give the values a real press has.
  Object.defineProperty(event, 'pageX', { value: x + window.scrollX });
  Object.defineProperty(event, 'pageY', { value: y + window.scrollY });
  target.dispatchEvent(event);
};

/**
 * A point in the gutter left of the text column, inside the editor, where a lasso may start.
 * Skips the block toolbar: a press on the hovered ⋮⋮ handle is not a lasso.
 */
const gutterX = (stage: HTMLElement, holder: HTMLElement, y: number): number => {
  const redactor = stage.querySelector(`[${DATA_ATTR.redactor}]`);
  const column = contentOf(holder).getBoundingClientRect();
  const from = Math.ceil(redactor?.getBoundingClientRect().left ?? column.left - 16) + 2;

  const steps = Math.max(0, Math.floor((column.left - 1 - from) / 2));
  const free = Array.from({ length: steps }, (_, index) => from + index * 2).find((x) => {
    const hit = document.elementFromPoint(x, y);

    return hit !== null && redactor?.contains(hit) === true && hit.closest(`[${DATA_ATTR.toolbar}]`) === null;
  });

  if (free !== undefined) {
    return free;
  }
  return from;
};

/** Selects blocks the real way: a lasso drag from the gutter, as a user does. */
const lasso = async (stage: HTMLElement, from: HTMLElement, to: HTMLElement): Promise<void> => {
  // The press must land on screen: elementFromPoint finds nothing outside the viewport.
  from.scrollIntoView({ block: 'center' });
  const top = contentOf(from).getBoundingClientRect().top + 2;
  const x = gutterX(stage, from, top);
  const bottom = contentOf(to).getBoundingClientRect().bottom - 2;

  mouse('mousedown', x, top);
  // The lasso reads moves at most every 10ms.
  await pause(20);
  mouse('mousemove', x + 40, bottom);
  await pause(20);
  mouse('mouseup', x + 40, bottom);
};

/** Clears the plates the real way: a press in the gutter with no drag. */
const clearPlates = (stage: HTMLElement): void => {
  const first = stage.querySelector<HTMLElement>(holderSelector);

  window.getSelection()?.removeAllRanges();
  if (first === null) {
    return;
  }
  first.scrollIntoView({ block: 'nearest' });
  const y = contentOf(first).getBoundingClientRect().top + 2;
  const x = gutterX(stage, first, y);

  mouse('mousedown', x, y);
  mouse('mouseup', x, y);
};

/**
 * Selects every block the real way: Cmd+A in a read-only editor. The keydown goes to the document
 * with the page selection inside the editor, the path a reader's Cmd+A takes after a click.
 */
const selectAll = (stage: HTMLElement): void => {
  const redactor = stage.querySelector(`[${DATA_ATTR.redactor}]`);
  const walker = redactor === null ? null : document.createTreeWalker(redactor, NodeFilter.SHOW_TEXT);
  const text = walker?.nextNode() ?? null;

  if (text === null) {
    return;
  }
  window.getSelection()?.collapse(text, 0);
  document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'a', code: 'KeyA', metaKey: true }));
};

/** Draws each plate's box and its edges against the holder and the text column; fills the table. */
const drawPlates = (stage: HTMLElement, table: HTMLTableElement): string => {
  stage.querySelector('.hg-marks')?.remove();
  const layer = el('div', 'hg-marks');
  const origin = stage.getBoundingClientRect();
  const head = el('tr');

  head.append(...['Block', 'Top', 'Bottom', 'Left', 'Right'].map((label) => el('th', undefined, label)));
  table.replaceChildren(head);
  const looks = new Set<string>();

  for (const holder of stage.querySelectorAll<HTMLElement>(`${holderSelector}[${DATA_ATTR.selected}="true"]`)) {
    const plate = plateLayer(holder);

    if (plate === null) {
      continue;
    }
    const box = layerBox(plate);
    const own = holder.getBoundingClientRect();
    const column = contentOf(holder).getBoundingClientRect();
    const edges = [box.top - own.top, own.bottom - box.bottom, column.left - box.left, box.right - column.right].map(formatPx);
    const mark = el('div', 'hg-mark');

    mark.style.left = `${box.left - origin.left}px`;
    mark.style.top = `${box.top - origin.top}px`;
    mark.style.width = `${box.right - box.left}px`;
    mark.style.height = `${box.bottom - box.top}px`;
    mark.append(el('span', 'hg-mark__px', `${edges[0]} · ${edges[1]}`));
    layer.append(mark);

    const row = el('tr');

    row.append(el('td', undefined, holder.getAttribute('data-blok-component') ?? 'block'), ...edges.map((value) => el('td', 'gg-num', value)));
    table.append(row);
    looks.add(`Color ${plate.style.backgroundColor}, corner ${plate.style.borderTopLeftRadius}, fade ${plate.style.transitionDuration} ${plate.style.transitionTimingFunction}`);
  }
  stage.append(layer);

  return looks.size === 0 ? 'Nothing is selected. Press a button above.' : [...looks].join('. ');
};

export const renderHighlightGallery = ({ container, mount }: { container: HTMLElement; mount: MountHighlightEditor }): HighlightGalleryHandle => {
  const root = el('div', 'gg hg');
  const refreshers: Array<() => void> = [];

  // Blok's tokens are declared on [data-blok-interface] roots only.
  root.setAttribute('data-blok-interface', 'highlight-gallery');
  root.setAttribute('data-blok-testid', 'highlight-gallery');
  container.append(root);
  root.append(el('h1', 'gg-heading', 'Highlights'));

  const stageFor = (parent: HTMLElement, blocks: OutputBlockData[], readOnly = true): { stage: HTMLElement; ready: Promise<HighlightEditor> } => {
    const stage = el('div', 'gg-stage');

    parent.append(stage);

    return { stage, ready: mount(stage, blocks, { readOnly }) };
  };

  // Selection plate.
  const plate = section(root, 'Selection plate', 'A selected block shows one translucent plate over it: a little in from the block\'s top and bottom, and past its content box on each side. A list item sits closer in next to another list item. A selected container shows one plate; its children show none. The marks read the plate\'s edges; the table lists top and bottom against the block, left and right against the content box.');
  const plateBar = el('div', 'hg-bar');
  const plateReadout = el('p', 'hg-readout');
  const plateTable = el('table', 'gg-table hg-table');

  plateTable.setAttribute('aria-label', 'Plate edges');
  plateReadout.setAttribute('role', 'status');
  const plateSpecimen = stageFor(plate, PLATE_BLOCKS);
  const redrawPlates = (): void => {
    plateReadout.textContent = drawPlates(plateSpecimen.stage, plateTable);
  };
  // The plate fades in; measure once it has settled.
  const afterFade = (): void => {
    setTimeout(redrawPlates, 400);
  };

  plateBar.append(
    button('Select all', () => {
      selectAll(plateSpecimen.stage);
      afterFade();
    }),
    button('Select some', () => {
      const from = holderOf(plateSpecimen.stage, SOME[0]);
      const to = holderOf(plateSpecimen.stage, SOME[1]);

      if (from !== null && to !== null) {
        void lasso(plateSpecimen.stage, from, to).then(afterFade);
      }
    }),
    button('Clear', () => {
      clearPlates(plateSpecimen.stage);
      afterFade();
    })
  );
  plate.insertBefore(plateBar, plateSpecimen.stage);
  plate.append(plateReadout, plateTable);
  refreshers.push(redrawPlates);
  void plateSpecimen.ready.then(() => {
    // In a frame: redrawing inside the observer callback trips its loop guard.
    new ResizeObserver(() => requestAnimationFrame(redrawPlates)).observe(plateSpecimen.stage);
  });

  /** A section whose button selects its specimen and whose table reads it back once the plate has faded in. */
  const measured = (title: SectionTitle, text: string, blocks: OutputBlockData[], options: {
    label: string;
    table: string;
    head: string[];
    select: (stage: HTMLElement, editor: HighlightEditor) => void;
    read: (stage: HTMLElement) => Cell[][];
    readOnly?: boolean;
  }): { node: HTMLElement; stage: HTMLElement; ready: Promise<HighlightEditor>; redraw: () => void } => {
    const node = section(root, title, text);
    const bar = el('div', 'hg-bar');
    const table = readoutTable(options.table);
    const specimen = stageFor(node, blocks, options.readOnly ?? true);
    const redraw = (): void => fillTable(table, options.head, options.read(specimen.stage));

    bar.append(button(options.label, () => {
      void specimen.ready.then((editor) => {
        options.select(specimen.stage, editor);
        setTimeout(redraw, 400);
      });
    }));
    node.insertBefore(bar, specimen.stage);
    node.append(table);
    refreshers.push(redraw);
    // A selection made any way (a button, a lasso, a click) is read once its plate has faded in.
    new MutationObserver(() => setTimeout(redraw, 400)).observe(specimen.stage, { subtree: true, attributeFilter: [DATA_ATTR.selected, 'aria-selected'] });

    return { node, ...specimen, redraw };
  };
  // The block box reaches this far past the content box on each side.
  const dropOverhang = (): number => px(getComputedStyle(root).getPropertyValue('--blok-dnd-drop-indicator-overhang'));
  const selectOne = (id: string) => (_stage: HTMLElement, editor: HighlightEditor): void => editor.blocks.scrollToBlock?.(id, { select: true });

  // Plate corners: a plate over a rounded frame shares the frame's centre.
  measured('Plate corners', 'Over a curved frame the plate shares the frame\'s centre: its corner is the frame\'s corner plus the gap between them. A table\'s plate is its grid, so it is square. A block with no frame, a bookmark and an audio player keep the flat plate corner. Every value is read from the page.', CORNER_BLOCKS, {
    label: 'Select all',
    table: 'Plate corners',
    head: ['Block', 'Frame corner', 'Gap', 'Plate corner'],
    select: (stage) => selectAll(stage),
    read: (stage) => CORNER_IDS.flatMap((id) => {
      const holder = holderOf(stage, id);
      const read = holder === null ? undefined : platesOf(holder)[0];

      if (holder === null || read === undefined) {
        return [];
      }
      const frame = frameIn(read.part ?? contentOf(holder), holder, read.box, 2 * dropOverhang());

      return [[holder.getAttribute('data-blok-component') ?? id, frame === null ? 'none' : frame.corner, frame === null ? '—' : frame.box.left - read.box.left, read.corner]];
    }),
  });

  // The text column. Editable: the ⋮⋮ handle shows only in an editor that can be edited.
  const column = measured('Text column', 'The text sits a little inside the content box, as in Notion\'s block. The block box is the content box plus the drop overhang on each side; the plate is the block box a little in, so it reaches past the text on both sides. Select the line for the plate; hover it for the ⋮⋮ handle.', [p('tc1', 'Hover this line, or select it with the button.')], {
    label: 'Select the line',
    table: 'Text column',
    head: ['Measure', 'px'],
    readOnly: false,
    select: selectOne('tc1'),
    read: (stage) => {
      const holder = holderOf(stage, 'tc1');

      if (holder === null) {
        return [];
      }
      const content = contentOf(holder);
      const line = content.querySelector<HTMLElement>('[contenteditable]:not([data-blok-mutation-free])') ?? content;
      const box = asBox(content.getBoundingClientRect());
      const lineBox = line.getBoundingClientRect();
      const lineStyle = getComputedStyle(line);
      const text = { left: lineBox.left + px(lineStyle.paddingLeft) + px(lineStyle.borderLeftWidth), right: lineBox.right - px(lineStyle.paddingRight) - px(lineStyle.borderRightWidth) };
      const block = { left: box.left - dropOverhang(), right: box.right + dropOverhang() };
      const plateBox = holder.getAttribute(DATA_ATTR.selected) === 'true' ? platesOf(holder)[0]?.box : undefined;
      const handle = stage.querySelector(HANDLES[0].selector);
      const handleBox = handle !== null && isShown(handle) ? handle.getBoundingClientRect() : null;
      const dash = (value: number | undefined): Cell => value ?? '—';

      return [
        ['Block box width', block.right - block.left],
        ['Content box width', width(box)],
        ['Text column width', text.right - text.left],
        ['Text into the content box', text.left - box.left],
        ['Text into the block box', text.left - block.left],
        ['Plate width', dash(plateBox === undefined ? undefined : width(plateBox))],
        ['Plate past the text', dash(plateBox === undefined ? undefined : text.left - plateBox.left)],
        ['Plate inside the block box', dash(plateBox === undefined ? undefined : plateBox.left - block.left)],
        ['⋮⋮ handle before the text', dash(handleBox === null ? undefined : text.left - handleBox.right)],
      ];
    },
  });

  // The handle fades in on hover, and comes late on a busy page. A pointer that rests sends no
  // second event, so read again until the handle shows.
  const handleRead: { timer?: ReturnType<typeof setTimeout> } = {};
  const readHandle = (triesLeft: number): void => {
    clearTimeout(handleRead.timer);
    handleRead.timer = setTimeout(() => {
      const handle = column.stage.querySelector(HANDLES[0].selector);

      column.redraw();
      if (triesLeft > 0 && (handle === null || !isShown(handle))) readHandle(triesLeft - 1);
    }, 300);
  };

  column.stage.addEventListener('mouseover', () => readHandle(15));

  // Picture plates hug the picture at any width.
  measured('Picture plates', 'A picture or a player shows its plate over the picture and its caption, not over the row: the gap out on every side, and the frame\'s corner plus the gap. A narrow one keeps a narrow plate.', PICTURE_BLOCKS, {
    label: 'Select both',
    table: 'Picture plates',
    head: ['Block', 'Block width', 'Plate width', 'Left', 'Right', 'Top', 'Bottom', 'Frame corner', 'Plate corner'],
    select: (stage) => selectAll(stage),
    read: (stage) => PICTURE_BLOCKS.flatMap(({ id = '' }) => {
      const holder = holderOf(stage, id);
      const read = holder === null ? undefined : platesOf(holder)[0];

      if (holder === null || read === undefined || read.part === null) {
        return [];
      }
      const part = read.part.getBoundingClientRect();
      const frame = frameIn(read.part, holder, read.box, 2 * dropOverhang());

      return [[
        holder.getAttribute('data-blok-component') ?? id,
        contentOf(holder).getBoundingClientRect().width,
        width(read.box),
        part.left - read.box.left,
        read.box.right - part.right,
        part.top - read.box.top,
        read.box.bottom - part.bottom,
        frame === null ? 'none' : frame.corner,
        read.corner,
      ]];
    }),
  });

  // Plate parts: one plate per part.
  measured('Plate parts', 'A block made of separate parts shows one plate per part, and none over the whole block. A database shows one on its title row and one on its view, as in Notion.', database('pd', ['Name', 'Notes'], [['Row one', 'A note'], ['Row two', '']]), {
    label: 'Select the database',
    table: 'Plate parts',
    head: ['Part', 'Width', 'Height', 'Corner', 'Gap above'],
    select: selectOne('pd'),
    read: (stage) => {
      const holder = holderOf(stage, 'pd');
      const plates = holder === null || holder.getAttribute(DATA_ATTR.selected) !== 'true' ? [] : platesOf(holder);

      return plates.map((read, index) => [`Part ${index + 1}`, width(read.box), height(read.box), read.corner, index === 0 ? '—' : read.box.top - plates[index - 1].box.bottom]);
    },
  });

  // Page link plate.
  measured('Page link plate', 'A page link\'s plate is its row with a ring around it, not the whole block.', PAGE_LINK_BLOCKS, {
    label: 'Select the link',
    table: 'Page link plate',
    head: ['Measure', 'px'],
    select: selectOne('pl1'),
    read: (stage) => {
      const holder = holderOf(stage, 'pl1');
      const row = holder === null ? null : contentOf(holder).querySelector('a');
      const read = holder === null || holder.getAttribute(DATA_ATTR.selected) !== 'true' ? undefined : platesOf(holder)[0];

      if (row === null || read === undefined) {
        return [];
      }
      const box = row.getBoundingClientRect();

      return [
        ['Row height', box.height],
        ['Ring top', box.top - read.box.top],
        ['Ring right', read.box.right - box.right],
        ['Ring bottom', read.box.bottom - box.bottom],
        ['Ring left', box.left - read.box.left],
      ];
    },
  });

  // Lasso.
  const lassoSection = section(root, 'Lasso', 'Drag from the margin beside the blocks of the first section. The rectangle takes the plate\'s color, square corners and a clear border. It sits over the plates, so where they overlap the tint doubles.');
  const lassoReadout = el('div', 'hg-swatches');

  lassoSection.append(lassoReadout);
  const readLasso = (): void => {
    const rect = plateSpecimen.stage.querySelector(`[${DATA_ATTR.overlayRectangle}]`);

    if (rect === null) {
      return;
    }
    const style = getComputedStyle(rect);

    lassoReadout.replaceChildren(swatch(style.backgroundColor, `Fill ${style.backgroundColor}, corner ${style.borderTopLeftRadius}, border ${style.borderTopWidth} ${style.borderTopColor}`));
  };

  refreshers.push(readLasso);

  // Text selection.
  const textSection = section(root, 'Text selection', 'Selected text takes a translucent blue and keeps its own color. While a menu has the focus, the text keeps a gray fake selection instead, as in Notion. Both colors are read from the page.');
  const textBar = el('div', 'hg-bar');
  const textReadout = el('div', 'hg-swatches');
  const textSpecimen = stageFor(textSection, [p('t1', 'Select a word in this line to see the text selection.')]);
  const selectWord = (): void => {
    const line = textSpecimen.stage.querySelector(`[${DATA_ATTR.elementContent}] [contenteditable]:not([data-blok-mutation-free]), [${DATA_ATTR.elementContent}]`);
    const walker = line === null ? null : document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const text = walker?.nextNode() ?? null;
    const at = text?.textContent?.indexOf('word') ?? -1;

    if (text === null || at < 0) {
      return;
    }
    const range = document.createRange();

    range.setStart(text, at);
    range.setEnd(text, at + 'word'.length);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };
  const readText = (): void => {
    const line = textSpecimen.stage.querySelector(`[${DATA_ATTR.elementContent}]`);
    const fake = textSpecimen.stage.querySelector(`[${DATA_ATTR.fakeBackground}]`);
    const native = line === null ? '' : getComputedStyle(line, '::selection').backgroundColor;
    const chips = [swatch(native, `Text selection (--blok-blue-fill-text-selection-overlay) ${native}`)];

    if (fake !== null) {
      // The fake selection paints with an inset box-shadow, not a background.
      const color = /rgba?\([^)]*\)/.exec(getComputedStyle(fake).boxShadow)?.[0] ?? 'none';

      chips.push(swatch(color, `Fake selection (--blok-gray-fill-soft-overlay) ${color}`));
    }
    textReadout.replaceChildren(...chips);
  };

  textBar.append(
    button('Select a word', () => {
      selectWord();
      readText();
    }),
    button('Show the fake selection', () => {
      void textSpecimen.ready.then((editor) => {
        selectWord();
        editor.selection.setFakeBackground();
        window.getSelection()?.removeAllRanges();
        readText();
      });
    }),
    button('Clear', () => {
      void textSpecimen.ready.then((editor) => {
        editor.selection.removeFakeBackground();
        window.getSelection()?.removeAllRanges();
        readText();
      });
    })
  );
  textSection.insertBefore(textBar, textSpecimen.stage);
  textSection.append(textReadout);
  refreshers.push(readText);

  // Hover. Editable: a read-only to-do box takes no hover.
  const hover = section(root, 'Hover', 'No block ever takes a hover fill. A part that acts like a row or a button does: a page link, a file row, a bookmark card, a contents row, a breadcrumb crumb, the toggle arrow and an empty to-do box. A page mention takes its own gray. Hover them below.');
  const hoverReadout = el('div', 'hg-swatches');

  stageFor(hover, HOVER_BLOCKS, false);
  hover.append(hoverReadout);
  refreshers.push(() => {
    const fill = getComputedStyle(root).getPropertyValue('--blok-fill-hover-overlay').trim();

    hoverReadout.replaceChildren(swatch(fill, `Row hover fill ${fill}`));
  });

  // Only the innermost controls show. Editable: a read-only editor shows no + or ⋮⋮.
  const innermost = section(root, 'Only the innermost controls', 'Hovering a part that shows its own + and ⋮⋮, such as a database row, hides the outer block\'s. Only one set ever shows. Nested blocks in a container share one toolbar, so they show one set too. Hover a row below.');
  const innermostReadout = el('p', 'hg-readout');
  const innermostSpecimen = stageFor(innermost, database('ic', ['Name'], [['Hover this row']]), false);
  const readHandles = (): void => {
    const shown = HANDLES.flatMap(({ selector, name }) => [...innermostSpecimen.stage.querySelectorAll(selector)].filter(isShown).map(() => name));

    innermostReadout.textContent = `${shown.length} ⋮⋮ showing${shown.length === 0 ? '' : `: ${shown.join(', ')}`}.`;
  };

  innermostReadout.setAttribute('role', 'status');
  innermost.append(innermostReadout);
  innermostSpecimen.stage.addEventListener('mouseover', () => setTimeout(readHandles, 300));
  refreshers.push(readHandles);

  // Drag and drop, drawn still with the attributes the drag controller sets.
  const drag = section(root, 'Drag and drop', 'Every drop paint spans the block box: the content box plus the drop overhang on each side. The drop line sits just outside the block, with a notch in the page color at its start. The side bar for a column drop is as tall as the block, its outer edge out past the block box. A drop into an empty toggle fills its block box, square, and draws nothing else. A side drop tints its container. The ghost is a see-through clone.');
  const dragReadout = el('div', 'hg-swatches');
  const dragTable = readoutTable('Drop paint');
  const dragSpecimen = stageFor(drag, DRAG_BLOCKS);
  const ghostSlot = el('div', 'hg-ghost-slot');
  const tint = new DropParentTint();

  drag.append(dragReadout, dragTable, ghostSlot);
  const indicate = (id: string, edge: string, lead = false): void => {
    const holder = holderOf(dragSpecimen.stage, id);

    if (holder === null) {
      return;
    }
    const own = holder.getBoundingClientRect();
    const column = contentOf(holder).getBoundingClientRect();

    holder.style.setProperty('--drop-indicator-side-left', `${column.left - own.left}px`);
    holder.style.setProperty('--drop-indicator-side-right', `${own.right - column.right}px`);
    holder.setAttribute('data-drop-indicator', edge);
    if (lead) {
      holder.setAttribute('data-drop-indicator-lead', '');
    }
  };
  /** The drop line, side bar and drop-into fill, measured against the block box. */
  const readDrops = (): Cell[][] => {
    const overhang = dropOverhang();
    const blockBox = (holder: HTMLElement): Box => {
      const box = asBox(contentOf(holder).getBoundingClientRect());

      return { ...box, left: box.left - overhang, right: box.right + overhang };
    };
    const [lineHolder, barHolder, intoHolder] = ['d1', 'd5', 'd7'].map((id) => holderOf(dragSpecimen.stage, id));
    const rows: Cell[][] = [];

    if (lineHolder !== null) {
      const line = pseudoBox(lineHolder, '::before');
      const notch = /(-?[\d.]+)px/.exec(getComputedStyle(lineHolder, '::before').boxShadow);

      if (line !== null) {
        rows.push(
          ['Drop line width', width(line)],
          ['Its block box width (line)', width(blockBox(lineHolder))],
          ['Drop line thickness', height(line)],
          ['Drop line notch', Math.abs(px(notch?.[1] ?? ''))],
          ['Drop line below the block', line.top - lineHolder.getBoundingClientRect().bottom]
        );
      }
    }
    if (barHolder !== null) {
      const bar = pseudoBox(barHolder, '::before');

      if (bar !== null) {
        rows.push(
          ['Side bar height', height(bar)],
          ['Its block height (bar)', barHolder.getBoundingClientRect().height],
          ['Side bar width', width(bar)],
          ['Side bar out of the block box', blockBox(barHolder).left - bar.left]
        );
      }
    }
    if (intoHolder !== null) {
      const fill = pseudoBox(intoHolder, '::before');
      const box = blockBox(intoHolder);
      const others = pseudoBox(intoHolder, '::after') === null && !intoHolder.hasAttribute('data-drop-indicator-lead');

      if (fill !== null) {
        rows.push(
          ['Drop-into fill width', width(fill)],
          ['Its block box width (fill)', width(box)],
          ['Drop-into fill height', height(fill)],
          ['Its block height (fill)', intoHolder.getBoundingClientRect().height],
          ['Drop-into fill corner', px(getComputedStyle(intoHolder, '::before').borderTopLeftRadius)],
          ['Drop-into other paint', others ? 'none' : 'some']
        );
      }
    }

    return rows;
  };
  const drawDrag = (): void => {
    indicate('d1', 'bottom');
    indicate('d3', 'bottom', true);
    indicate('d5', 'left');
    indicate('d7', 'into');
    tint.show(holderOf(dragSpecimen.stage, 'd6'));
    fillTable(dragTable, ['Measure', 'px'], readDrops());
    const line = holderOf(dragSpecimen.stage, 'd1');
    const lineStyle = line === null ? null : getComputedStyle(line, '::before');
    const parent = holderOf(dragSpecimen.stage, 'd6');
    const parentStyle = parent === null ? null : getComputedStyle(parent, '::after');
    const into = holderOf(dragSpecimen.stage, 'd7');
    const intoStyle = into === null ? null : getComputedStyle(into, '::before');
    const chips: HTMLElement[] = [];

    if (lineStyle !== null) {
      chips.push(swatch(lineStyle.backgroundColor, `Drop line ${lineStyle.backgroundColor}`));
    }
    if (intoStyle !== null) {
      chips.push(swatch(intoStyle.backgroundColor, `Drop-into fill ${intoStyle.backgroundColor}`));
    }
    if (parentStyle !== null) {
      chips.push(swatch(parentStyle.backgroundColor, `Container tint ${parentStyle.backgroundColor}, corner ${parentStyle.borderTopLeftRadius}`));
    }

    // The real ghost classes on a clone, held in place instead of following a pointer.
    const source = line === null ? null : contentOf(line);

    if (source !== null) {
      const ghost = el('div', PREVIEW_STYLES.base);

      ghost.setAttribute('data-blok-interface', 'drag-preview');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.position = 'relative';
      ghost.append(source.cloneNode(true));
      ghostSlot.replaceChildren(el('p', 'gg-text', 'The ghost:'), ghost);
      const style = getComputedStyle(ghost);

      chips.push(swatch(style.backgroundColor, `Ghost opacity ${style.opacity}, shadow ${style.boxShadow}`));
    }
    dragReadout.replaceChildren(...chips);
  };

  void dragSpecimen.ready.then(() => requestAnimationFrame(drawDrag));
  refreshers.push(drawDrag);

  // Database cell selection. Editable: a read-only grid takes no range.
  // One row: the fill handle shows only on a one-row range.
  const cellIds = { from: ['cs-r0', 'cs-c1'], to: ['cs-r0', 'cs-c2'] };
  const cellOf = (stage: HTMLElement, [row, column]: string[]): HTMLElement | null => stage.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${row}"] [role="gridcell"][data-property-id="${column}"]`);

  measured('Database cell selection', 'A drag across database cells selects them as in Notion: every cell takes a light blue fill, the start cell a ring with a small corner, the range a thin box, and a round handle sits on the range\'s corner.', database('cs', ['Name', 'Notes', 'More'], [['Row one', 'one', 'a'], ['Row two', 'two', 'b']]), {
    label: 'Select cells',
    table: 'Cell selection',
    head: ['Measure', 'Value'],
    readOnly: false,
    select: (stage) => {
      const from = cellOf(stage, cellIds.from);
      const to = cellOf(stage, cellIds.to);

      if (from !== null && to !== null) {
        dragCells(from, to);
      }
    },
    read: (stage) => {
      const start = cellOf(stage, cellIds.from);
      const end = cellOf(stage, cellIds.to);
      const handle = stage.querySelector('[data-blok-database-table-fill-handle]');

      if (start === null || end === null || handle === null || start.getAttribute('aria-selected') !== 'true') {
        return [];
      }
      const style = getComputedStyle(start);
      const range = getComputedStyle(start, '::after');
      const ring = /(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px/.exec(style.boxShadow);
      const dot = handle.getBoundingClientRect();
      const endBox = end.getBoundingClientRect();
      const endStyle = getComputedStyle(end);
      // The ring's corner: the cell's grid line is outside it.
      const corner = { right: endBox.right - px(endStyle.borderRightWidth), bottom: endBox.bottom - px(endStyle.borderBottomWidth) };
      const dotStyle = getComputedStyle(handle);

      return [
        ['Cell fill', /rgba?\([^)]*\)/.exec(style.backgroundImage)?.[0] ?? 'none'],
        ['Start cell ring', px(ring?.[4] ?? '')],
        ['Start cell corner', px(style.borderTopLeftRadius)],
        ['Range box line', px(range.borderTopWidth)],
        ['Range box corner', px(range.borderTopLeftRadius)],
        ['Handle width', dot.width],
        ['Handle height', dot.height],
        ['Handle corner', dotStyle.borderTopLeftRadius],
        ['Handle off the range corner', Math.hypot(dot.left + dot.width / 2 - corner.right, dot.top + dot.height / 2 - corner.bottom)],
      ];
    },
  });

  // Jump to a block.
  const jump = section(root, 'Jump to a block', 'A link to a block scrolls to it and selects it: the plate fades in and stays. A jump that does not select shows the plate for a moment. Undo and redo never flash.');
  const jumpBar = el('div', 'hg-bar');
  const jumpReadout = el('p', 'hg-readout');
  const jumpSpecimen = stageFor(jump, JUMP_BLOCKS);
  const watchJump = (editor: HighlightEditor, select: boolean): void => {
    const holder = holderOf(jumpSpecimen.stage, 'j3');

    if (holder === null || editor.blocks.scrollToBlock === undefined) {
      return;
    }
    const animations = new Set<string>();
    const onStart = (event: AnimationEvent): void => {
      animations.add(`${event.animationName} on ${event.target === holder ? 'the block' : 'a part of it'}`);
    };

    clearPlates(jumpSpecimen.stage);
    holder.addEventListener('animationstart', onStart);
    editor.blocks.scrollToBlock('j3', { select });
    setTimeout(() => {
      holder.removeEventListener('animationstart', onStart);
      const selected = holder.getAttribute(DATA_ATTR.selected) === 'true';

      jumpReadout.textContent = `Selected after 2s: ${selected ? 'yes' : 'no'}. Animations: ${animations.size === 0 ? 'none' : [...animations].join(', ')}.`;
    }, 2000);
  };

  jumpBar.append(
    button('Jump and select', () => {
      void jumpSpecimen.ready.then((editor) => watchJump(editor, true));
    }),
    button('Jump without selecting', () => {
      void jumpSpecimen.ready.then((editor) => watchJump(editor, false));
    })
  );
  jump.insertBefore(jumpBar, jumpSpecimen.stage);
  jump.append(jumpReadout);

  // Notion reference.
  const reference = section(root, 'Notion reference', 'Notion reference: highlights Blok does not draw yet, as Notion draws them.');
  const referenceTable = el('table', 'gg-table hg-table');
  const referenceHead = el('tr');

  referenceHead.append(el('th', undefined, 'Highlight'), el('th', undefined, 'Look'));
  referenceTable.append(referenceHead);
  for (const row of NOTION_REFERENCE) {
    const line = el('tr');
    const look = el('td');

    look.append(row.color === undefined ? el('span', undefined, row.look) : swatch(row.color, row.look));
    line.append(el('td', undefined, row.what), look);
    referenceTable.append(line);
  }
  reference.append(referenceTable);

  // Tokens.
  const tokens = section(root, 'Tokens', 'Every highlight value, read from Blok\'s stylesheets. Now is the value on this page in its current theme.');
  const tokenTable = el('table', 'gg-table hg-table');

  tokens.append(tokenTable);
  // Blok's stylesheet arrives with the first editor, so the tokens are read after it.
  const fillTokens = (): void => {
    const now = getComputedStyle(root);
    const sheets = [...document.styleSheets, ...document.adoptedStyleSheets];
    const head = el('tr');

    head.append(...['Token', 'Now', 'Light', 'Dark'].map((label) => el('th', undefined, label)));
    tokenTable.replaceChildren(head);
    for (const token of HIGHLIGHT_TOKENS) {
      const value = now.getPropertyValue(token).trim();
      const themes = themeValues(token, sheets);
      const row = el('tr');

      row.append(
        el('td', 'gg-token', token),
        el('td', undefined, value === '' ? '—' : value),
        el('td', undefined, themes.light ?? '—'),
        el('td', undefined, themes.dark ?? '—')
      );
      tokenTable.append(row);
    }
  };

  refreshers.push(fillTokens);
  void plateSpecimen.ready.then(() => requestAnimationFrame(() => refreshers.forEach((refresh) => refresh())));

  return { refresh: () => refreshers.forEach((refresh) => refresh()) };
};
