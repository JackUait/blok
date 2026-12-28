/**
 * Scrollbar corner law: a scrollbar never runs into a rounded corner.
 *
 * A scroll area that fills a rounded card puts its scrollbar's ends under the
 * card's corner curves, where the curve clips it. The fix is Blok's own thumb
 * (`src/components/utils/scroll-thumb.ts`), whose track stops short of each
 * corner; inside a popover, mark the scroll area `data-blok-popover-scroller`
 * and the popover's thumb follows it.
 *
 * Every scroll area in `src/` is listed below with a verdict. A new one fails
 * this test until it is listed, so the question is asked each time.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const SRC = join(ROOT, 'src');

type Verdict =
  /** Blok's thumb draws the bar, so its track clears the corners. */
  | { kind: 'thumb'; how: string }
  /** No scrollbar shows: a rule whose selector holds `token` sets `scrollbar-width: none`. */
  | { kind: 'hidden'; token: string }
  /** The native bar cannot meet a corner. `why` names what was read. */
  | { kind: 'clear'; why: string }
  /** Breaks the law today. Fix it and move it to `thumb`; never add a new one. */
  | { kind: 'broken'; where: string }
  /** Not settled from the source alone. `missing` says what to look at. */
  | { kind: 'unchecked'; missing: string };

const thumb = (how: string): Verdict => ({ kind: 'thumb', how });
const hidden = (token: string): Verdict => ({ kind: 'hidden', token });
const clear = (why: string): Verdict => ({ kind: 'clear', why });
const broken = (where: string): Verdict => ({ kind: 'broken', where });
const unchecked = (missing: string): Verdict => ({ kind: 'unchecked', missing });

const DB = 'src/styles/database.css';
const FILE = 'src/styles/file.css';
const DARKROOM = 'src/tools/image/darkroom';

/** Verdicts come from reading the CSS and the DOM-building code, not from a browser. */
const SCROLL_AREAS: Record<string, Verdict> = {
  'src/styles/breadcrumb.css :: [data-blok-page-menu-body]': thumb('ScrollThumb in components/breadcrumbs/page-menu.ts'),
  'src/styles/math.css :: [data-blok-math-body]': thumb('sideways ScrollThumb on a rail clear of the corners, in tools/math/index.ts'),
  'src/styles/math.css :: [data-blok-math-source]': clear('wraps, so no x bar; its y bar has the Done button and 10px of row padding beside it and 8px below, against a 10px card'),
  'src/styles/assistant.css :: [data-blok-assistant-reply]': clear('a 44px head above and a 44px row below, against a 12px card'),
  'src/styles/assistant.css :: [data-blok-assistant-reply] pre': broken('x bar along its own 10px bottom corners'),

  [`${DB} :: [data-blok-database-peek-scrollbar][data-blok-top-layer][popover]`]: clear('fixed at the window edge, no radius'),
  [`${DB} :: [data-blok-database-drawer-content]`]: broken('center peek: reaches the 12px drawer bottom'),
  [`${DB} :: [data-blok-database-title-row] > [data-blok-database-title]:focus:not([hidden])`]: hidden('[data-blok-database-title]:focus'),
  [`${DB} :: [data-blok-database-tab-overflow-dropdown] > [role="listbox"]`]: thumb('ScrollThumb in components/utils/overflow-list.ts'),
  [`${DB} :: [data-blok-database-layout-canvas]`]: broken('its own 12px top corners'),
  [`${DB} :: [data-blok-database-layout-panel-column]`]: clear('the builder fills the window, no radius'),
  [`${DB} :: [data-blok-database-layout-side]`]: clear('the builder fills the window, no radius'),
  [`${DB} :: [data-blok-database-drawer-pins]`]: unchecked('where the pins row lands inside the layout builder'),
  [`${DB} :: [data-blok-database-drawer][data-peek-mode="full"] [data-blok-database-drawer-details]`]: clear('fixed at the window edge, radius 0'),
  [`${DB} :: [data-blok-database-drawer][data-peek-mode="center"] [data-blok-database-drawer-details]`]: broken('reaches the 12px drawer bottom'),
  [`${DB} :: [data-blok-database-drawer][data-peek-mode="side"] [data-blok-database-drawer-details]`]: clear('the side drawer has no radius'),
  [`${DB} :: [data-blok-database-drawer-tabs]`]: unchecked('where the tabs row lands inside the layout builder'),
  [`${DB} :: [data-blok-database-property-type-body]`]: thumb('ScrollThumb in database-property-type-popover.ts'),
  [`${DB} :: [data-blok-database-form-preview]`]: broken('scrolls itself, 12px corners'),
  [`${DB} :: [data-blok-database-confirm-dialog]`]: broken('scrolls itself, 12px corners'),
  [`${DB} :: [data-blok-database-csv-columns]`]: clear('24px of padding and buttons around it, against 12px'),
  [`${DB} :: textarea[data-blok-database-property-description][data-blok-field]`]: broken('a textarea with 8px corners'),
  [`${DB} :: [data-blok-database-options-editor]`]: unchecked('what follows it in the property submenu'),
  [`${DB} :: [data-blok-database-select-list]`]: thumb('data-blok-popover-scroller'),
  [`${DB} :: [data-blok-database-date-zone-list]`]: thumb('ScrollThumb in cells/date-editor.ts'),
  [`${DB} :: [data-blok-database-table-scroller]`]: clear('no rounded ancestor'),
  [`${DB} :: [data-blok-database-comment-mention-menu], [data-blok-database-comment-mention-menu][data-blok-top-layer][popover]`]: broken('scrolls itself, 10px corners'),
  [`${DB} :: [data-blok-database-filter-pills]`]: hidden('[data-blok-database-filter-pills]'),
  [`${DB} :: [data-blok-database-panel]`]: thumb('data-blok-popover-scroller'),
  [`${DB} :: [data-blok-database-tpl-gallery-body]`]: thumb('ScrollThumb in database-template-gallery.ts'),
  [`${DB} :: [data-blok-database-picker-list]`]: clear('a search field above and a separator and row below'),
  [`${DB} :: [data-blok-database-timeline-scroller]`]: clear('no rounded ancestor'),
  [`${DB} :: [data-blok-database-relation-editor] [role="listbox"]`]: thumb('data-blok-popover-scroller'),
  [`${DB} :: [data-blok-database-formula-reference]`]: clear('its bar sits on the divider between the two panes'),
  [`${DB} :: [data-blok-database-formula-help]`]: thumb('data-blok-popover-scroller'),
  [`${DB} :: [data-blok-database-drilldown-scroller]`]: broken('reaches the 12px panel bottom, both bars'),
  [`${DB} :: [data-blok-database-group-modal-body]`]: broken('reaches the 12px modal bottom, both bars'),
  [`${DB} :: :where([data-blok-database-dashboard-widget-header]) ~ [data-blok-database-dashboard-widget-body]`]: clear('12px of widget padding against a 10px radius'),

  'src/styles/emoji-picker.css :: [data-blok-emoji-picker]:not([data-emoji-picker-inline]) [data-emoji-picker-nav]': hidden('[data-emoji-picker-nav]'),

  [`${FILE} :: .blok-file-preview-bar`]: hidden('.blok-file-preview-bar'),
  [`${FILE} :: .blok-file-preview-pre, .blok-file-preview-md`]: broken('markdown and raw CSV: no status bar, so it reaches the 12px dialog bottom'),
  [`${FILE} :: .blok-file-preview-pre[data-role="file-preview-code"][data-wrap="false"]`]: hidden('.blok-file-preview-pre[data-role="file-preview-code"]'),
  [`${FILE} :: .blok-file-preview-md pre`]: broken('x bar along its own 10px bottom corners'),
  [`${FILE} :: .blok-file-preview-rail`]: hidden('.blok-file-preview-rail'),
  [`${FILE} :: .blok-file-preview-office`]: broken('docx and pdf: no status bar, so it reaches the 12px dialog bottom'),
  [`${FILE} :: .blok-file-preview-pdf-thumbs`]: clear('its bar is 168px in from the dialog corner'),
  [`${FILE} :: .blok-file-preview-film`]: broken('x bar on the 12px dialog bottom'),

  'src/styles/link-picker.css :: [data-link-options]': thumb('data-blok-popover-scroller'),
  'src/styles/mobile-bar.css :: [data-blok-inline-toolbar-bar] > [data-blok-popover-inline] > [data-blok-popover-container] > [data-blok-popover-items]': hidden('[data-blok-inline-toolbar-bar] > [data-blok-popover-inline] > [data-blok-popover-container] > [data-blok-popover-items]'),
  'src/styles/mobile-bar.css :: [data-blok-mobile-bar-tools]': hidden('[data-blok-mobile-bar-tools]'),
  'src/styles/page-title.css :: [data-blok-page-cover-picker], [data-blok-page-cover-picker][data-blok-top-layer][popover]': broken('scrolls itself, 10px corners'),
  'src/styles/tables.css :: [data-blok-table-fullscreen][data-blok-top-layer][popover]': hidden('[data-blok-table-fullscreen]'),
  'src/styles/tabs.css :: [data-blok-tabs-scroller]': hidden('[data-blok-tabs-scroller]'),

  [`${DARKROOM}/darkroom.css :: .blok-darkroom__studio-body`]: thumb('ScrollThumb in darkroom/index.ts'),
  [`${DARKROOM}/darkroom.css :: .blok-darkroom__shortcuts, .blok-darkroom__shortcuts[data-blok-top-layer][popover]`]: broken('scrolls itself, 10px corners'),

  'src/components/modules/assistant/live-preview.ts :: overflow-x-auto': clear('its wrapper has no radius'),
  'src/components/utils/popover/popover.const.ts :: overflow-y-auto': thumb('the popover list: ScrollThumb in popover-abstract.ts'),
  'src/shared/tool-classes/code.ts :: overflow-x-auto': broken('x bar on the 10px code card bottom'),
  'src/tools/callout/emoji-picker/index.ts :: overflow-y-auto': broken('inline picker: the body is the 10px card\'s first child'),
  'src/tools/code/constants.ts :: overflow-x-auto': broken('edit mode: the preview is last in the 10px code card'),
  'src/tools/database/database-board-view.ts :: overflowX=\'auto\'': clear('no rounded ancestor'),
  'src/tools/database/database-dashboard-view.ts :: overflow=\'auto\'': unchecked('where a dashboard with no chrome is mounted'),
  'src/tools/database/database-view.ts :: overflowX=\'auto\'': clear('no rounded ancestor'),
  'src/tools/table/table-operations.ts :: overflow-x-auto': thumb('sideways ScrollThumb on a rail under the grid: table-scroll-thumb.ts'),
};

/** Never raise it. Lower it with each fix. */
const BROKEN_BUDGET = 19;

const walk = (dir: string, extension: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) {
      return entry.name === 'playground' ? [] : walk(path, extension);
    }

    return entry.name.endsWith(extension) ? [path] : [];
  });

/** Comments are blanked, not cut, so offsets stay put. */
const blankComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, (comment) => ' '.repeat(comment.length));

const CSS_FILES = walk(SRC, '.css').map((path) => ({ path, source: blankComments(readFileSync(path, 'utf8')) }));

const cssAreas = (): string[] => CSS_FILES.flatMap(({ path, source }) => {
  const found = new Set<string>();

  for (const match of source.matchAll(/overflow(?:-[xy])?\s*:\s*(?:hidden\s+)?(?:auto|scroll|overlay)/g)) {
    const open = source.lastIndexOf('{', match.index);
    const before = Math.max(
      source.lastIndexOf('}', open - 1),
      source.lastIndexOf('{', open - 1),
      source.lastIndexOf(';', open - 1)
    );
    const selector = source.slice(before + 1, open).split(/\s+/).filter(Boolean).join(' ');

    found.add(`${relative(ROOT, path)} :: ${selector}`);
  }

  return [...found];
});

const tsAreas = (): string[] => walk(SRC, '.ts').flatMap((path) => {
  const found = new Set<string>();

  readFileSync(path, 'utf8').split('\n').forEach((line) => {
    const text = line.trim();

    if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) {
      return;
    }
    for (const match of line.matchAll(/\boverflow-(?:x-|y-)?(?:auto|scroll)\b|overflow[XY]?\s*=\s*'(?:auto|scroll)'/g)) {
      found.add(`${relative(ROOT, path)} :: ${match[0].replace(/\s+/g, '')}`);
    }
  });

  return [...found];
});

const hidesScrollbar = (token: string): boolean => CSS_FILES.some(({ source }) =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(([, selector, body]) =>
    selector.includes(token) && /scrollbar-width\s*:\s*none/.test(body)));

describe('Scrollbar corner law: a scrollbar never runs into a rounded corner', () => {
  const areas = [...cssAreas(), ...tsAreas()];

  it('finds the scroll areas (the scan is not silently empty)', () => {
    expect(areas.length).toBeGreaterThan(50);
  });

  it('every scroll area has a verdict: use ScrollThumb, or say why its bar cannot meet a corner', () => {
    expect(areas.filter((area) => !(area in SCROLL_AREAS))).toEqual([]);
  });

  it('lists no scroll area that is gone', () => {
    expect(Object.keys(SCROLL_AREAS).filter((area) => !areas.includes(area))).toEqual([]);
  });

  it('an area listed as hidden really hides its scrollbar', () => {
    const shown = Object.entries(SCROLL_AREAS)
      .filter(([, verdict]) => verdict.kind === 'hidden' && !hidesScrollbar(verdict.token))
      .map(([area]) => area);

    expect(shown).toEqual([]);
  });

  it('the list of areas that break the law only gets shorter', () => {
    const count = Object.values(SCROLL_AREAS).filter((verdict) => verdict.kind === 'broken').length;

    expect(count).toBe(BROKEN_BUDGET);
  });
});
