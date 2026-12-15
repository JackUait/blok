/**
 * Playground page for the highlight rules: selection plate, lasso, text selection, hover, drag and drop, jumps.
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
  'Lasso',
  'Text selection',
  'Hover',
  'Drag and drop',
  'Jump to a block',
  'Notion reference',
  'Tokens',
] as const;

export const HIGHLIGHT_TOKENS = [
  '--blok-blue-fill-selection-overlay',
  '--blok-blue-fill-text-selection-overlay',
  '--blok-fill-selection-inactive-overlay',
  '--blok-radius-selection',
  '--blok-fill-hover-overlay',
  '--blok-blue-line-drop',
  '--blok-line-strong',
  '--blok-dnd-drop-indicator-thickness',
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
  { what: 'Database cell range', look: 'fill 0.07, 2px inset ring, 9px round handle', color: 'rgba(35, 131, 226, 0.07)' },
  { what: 'Drop into a block', look: 'rgba(35, 131, 226, 0.14) over the whole block, square', color: 'rgba(35, 131, 226, 0.14)' },
  { what: 'Page mention, hovered', look: 'rgba(148, 148, 148, 0.15) and a 3px spread', color: 'rgba(148, 148, 148, 0.15)' },
  { what: 'Fake selection while a menu field has focus', look: 'gray rgba(42, 28, 0, 0.07), padding 2.5px 0. Blok keeps the native look', color: 'rgba(42, 28, 0, 0.07)' },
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
  li('d3', 'unordered', 'A list drop line starts at the text'),
  li('d4', 'unordered', 'The next bullet'),
  p('d5', 'A side line marks a column drop.'),
  { id: 'd6', type: 'callout', data: { emoji: '📌' }, content: ['d6a'] },
  p('d6a', 'The container a drop lands in takes a tint.', 'd6'),
];

const JUMP_BLOCKS: OutputBlockData[] = [
  p('j1', 'A link to a block scrolls to it and selects it.'),
  p('j2', 'The page above stays where it was.'),
  p('j3', 'This is the block the button jumps to.'),
];

const section = (root: HTMLElement, title: string, text: string): HTMLElement => {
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

  // 1. Selection plate.
  const plate = section(root, HIGHLIGHT_SECTIONS[0], 'A selected block shows one translucent plate over its whole tile, 2px in from the top and bottom and 4px past its text column. A list item sits 1px in next to another list item. A selected container shows one plate; its children show none. The marks read the plate\'s edges; the table lists top and bottom against the block, left and right against the text column.');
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

  // 2. Lasso.
  const lassoSection = section(root, HIGHLIGHT_SECTIONS[1], 'Drag from the margin beside the blocks above. The rectangle takes the plate\'s color, square corners and a 1px clear border. It sits over the plates, so where they overlap the tint doubles.');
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

  // 3. Text selection.
  const textSection = section(root, HIGHLIGHT_SECTIONS[2], 'Selected text takes a translucent blue and keeps its own color. While a menu has the focus, a fake selection keeps the same look.');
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
    const chips = [swatch(native, `Native selection ${native}`)];

    if (fake !== null) {
      const color = getComputedStyle(fake).backgroundColor;

      chips.push(swatch(color, `Fake selection ${color}`));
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

  // 4. Hover. Editable: a read-only to-do box takes no hover.
  const hover = section(root, HIGHLIGHT_SECTIONS[3], 'No block ever takes a hover fill. A part that acts like a row or a button does: a page link, a file row, a bookmark card, a contents row, a breadcrumb crumb, the toggle arrow and an empty to-do box. A page mention takes its own gray. Hover them below.');
  const hoverReadout = el('div', 'hg-swatches');

  stageFor(hover, HOVER_BLOCKS, false);
  hover.append(hoverReadout);
  refreshers.push(() => {
    const fill = getComputedStyle(root).getPropertyValue('--blok-fill-hover-overlay').trim();

    hoverReadout.replaceChildren(swatch(fill, `Row hover fill ${fill}`));
  });

  // 5. Drag and drop, drawn still with the attributes the drag controller sets.
  const drag = section(root, HIGHLIGHT_SECTIONS[4], 'The drop line is 4px, in the gap just outside the block, with a notch in the page color where a list line starts. A side line marks a column drop. The container a drop lands in takes a light tint. The ghost is a clone of each dragged block, see-through, with no shadow.');
  const dragReadout = el('div', 'hg-swatches');
  const dragSpecimen = stageFor(drag, DRAG_BLOCKS);
  const ghostSlot = el('div', 'hg-ghost-slot');
  const tint = new DropParentTint();

  drag.append(dragReadout, ghostSlot);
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
  const drawDrag = (): void => {
    indicate('d1', 'bottom');
    indicate('d3', 'bottom', true);
    indicate('d5', 'left');
    tint.show(holderOf(dragSpecimen.stage, 'd6'));
    const line = holderOf(dragSpecimen.stage, 'd1');
    const lineStyle = line === null ? null : getComputedStyle(line, '::before');
    const parent = holderOf(dragSpecimen.stage, 'd6');
    const parentStyle = parent === null ? null : getComputedStyle(parent, '::after');
    const chips: HTMLElement[] = [];

    if (lineStyle !== null) {
      chips.push(swatch(lineStyle.backgroundColor, `Drop line ${lineStyle.backgroundColor}, ${lineStyle.height} thick`));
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

  // 6. Jump to a block.
  const jump = section(root, HIGHLIGHT_SECTIONS[5], 'A link to a block scrolls to it and selects it: the plate fades in and stays. A jump that does not select shows the plate for a moment. Undo and redo never flash.');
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

  // 7. Notion reference.
  const reference = section(root, HIGHLIGHT_SECTIONS[6], 'Notion reference: highlights Blok does not draw yet, as Notion draws them.');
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

  // 8. Tokens.
  const tokens = section(root, HIGHLIGHT_SECTIONS[7], 'Every highlight value, read from Blok\'s stylesheets. Now is the value on this page in its current theme.');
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
