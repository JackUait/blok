/**
 * Playground page for the block gap rules (CLAUDE.md "Block gap rules").
 * Every specimen is a real Blok editor, read-only unless it says otherwise. The bands between blocks and every number
 * on them are read back from the page, so the page cannot drift from block-gaps.css.
 */
import type { OutputBlockData } from '@/types/data-formats/output-data';

/** Mounts an editor with these blocks into the holder, read-only unless told; resolves when it is ready. */
export type MountEditor = (holder: HTMLElement, blocks: OutputBlockData[], options?: { readOnly: boolean }) => Promise<void>;

export interface GapGalleryHandle {
  /** Redraws every band, e.g. after the page became visible. */
  refresh: () => void;
}

/** A block's spaces, by the tokens block-gaps.css reads. */
export interface SpaceRow {
  label: string;
  above: string;
  below: string;
  note?: string;
}

export const SPACE_ROWS: SpaceRow[] = [
  { label: 'Paragraph', above: '--blok-gap-paragraph-above', below: '--blok-gap-paragraph-below' },
  { label: 'Heading 1', above: '--blok-gap-heading-1-above', below: '--blok-gap-heading-1-below' },
  { label: 'Heading 2, toggle heading', above: '--blok-gap-heading-2-above', below: '--blok-gap-heading-2-below' },
  { label: 'Heading 3', above: '--blok-gap-heading-3-above', below: '--blok-gap-heading-3-below' },
  { label: 'Heading 4', above: '--blok-gap-heading-4-above', below: '--blok-gap-heading-4-below', note: 'The spaces of heading 3 until a host sets its own' },
  { label: 'Heading 5', above: '--blok-gap-heading-5-above', below: '--blok-gap-heading-5-below', note: 'The spaces of heading 3 until a host sets its own' },
  { label: 'Heading 6', above: '--blok-gap-heading-6-above', below: '--blok-gap-heading-6-below', note: 'The spaces of heading 3 until a host sets its own' },
  { label: 'Bullet, numbered, to-do, toggle', above: '--blok-gap-list-above', below: '--blok-gap-list-below', note: 'Two of them sit --blok-gap-list-row apart' },
  { label: 'Quote', above: '--blok-gap-quote-above', below: '--blok-gap-quote-below' },
  { label: 'Callout', above: '--blok-gap-callout-above', below: '--blok-gap-callout-below' },
  { label: 'Code', above: '--blok-gap-code-above', below: '--blok-gap-code-below' },
  { label: 'Divider', above: '--blok-gap-divider-above', below: '--blok-gap-divider-below' },
  { label: 'Table', above: '--blok-gap-table-above', below: '--blok-gap-table-below' },
  { label: 'Image, video, audio, embed', above: '--blok-gap-media-above', below: '--blok-gap-media-below' },
  { label: 'File', above: '--blok-gap-file-above', below: '--blok-gap-file-below' },
  { label: 'File with a caption', above: '--blok-gap-file-above', below: '--blok-gap-file-caption-below', note: 'Below runs from the caption\'s line' },
  { label: 'Bookmark', above: '--blok-gap-bookmark-above', below: '--blok-gap-bookmark-below' },
  { label: 'Table of contents', above: '--blok-gap-contents-above', below: '--blok-gap-contents-below' },
  { label: 'Breadcrumb', above: '--blok-gap-breadcrumb-above', below: '--blok-gap-breadcrumb-below' },
  { label: 'Page link', above: '--blok-gap-page-link-above', below: '--blok-gap-page-link-below', note: 'Two of them sit --blok-gap-page-link-row apart' },
  { label: 'Database, list view', above: '--blok-gap-database-above', below: '--blok-gap-database-list-below', note: 'Above runs to the title; below from the New page text' },
  { label: 'Database, board view', above: '--blok-gap-database-above', below: '--blok-gap-database-board-below', note: 'Below runs from the columns; a calendar ends at its last week; a table or timeline keeps its own room' },
  { label: 'Tabs, unknown block', above: '--blok-gap-card-above', below: '--blok-gap-card-below', note: 'Not in Notion: framed cards' },
  { label: 'Nesting', above: '--blok-gap-nested', below: '--blok-gap-nested', note: 'A first child sits this much closer; each level a last child closes adds it after' },
];

/** Formats a px value the way the bands show it: at most two decimals, no trailing zeros. */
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

const shown = (node: Element): boolean => {
  const rect = node.getBoundingClientRect();
  const style = getComputedStyle(node);

  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
};

const painted = (node: Element): boolean => {
  const style = getComputedStyle(node);
  const fill = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
  const border = ['top', 'bottom', 'left', 'right'].some((side) => parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0
    // Only a zero alpha is clear: rgb(0, 0, 0) is a black line, like the quote bar.
    && !/^rgba\(.*, 0\)$|transparent/.test(style.getPropertyValue(`border-${side}-color`)));

  return fill || border || /^(IMG|svg|VIDEO|AUDIO|IFRAME|CANVAS|INPUT)$/.test(node.tagName);
};

/**
 * What a block shows, top to bottom: its text line boxes and painted boxes, nested blocks included.
 * The same reading the gap law spec makes.
 */
const textNodes = (root: Element): Text[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  while (walker.nextNode() !== null) {
    nodes.push(walker.currentNode as Text);
  }

  return nodes;
};

/** The line boxes of a text node, if it shows and is not a list marker. */
const lineBoxes = (node: Text): DOMRect[] => {
  const host = node.parentElement;

  if (!node.textContent?.trim() || host === null || !shown(host) || host.closest('[data-list-marker]') !== null) {
    return [];
  }
  const range = document.createRange();

  range.selectNodeContents(node);

  return [...range.getClientRects()].filter((rect) => rect.width > 0);
};

export const visibleExtent = (holder: Element): { top: number; bottom: number } | null => {
  const rects = [
    ...textNodes(holder).flatMap(lineBoxes),
    ...[holder, ...holder.querySelectorAll('*')].filter((node) => shown(node) && painted(node)).map((node) => node.getBoundingClientRect()),
  ];

  return rects.length === 0 ? null : { top: Math.min(...rects.map((rect) => rect.top)), bottom: Math.max(...rects.map((rect) => rect.bottom)) };
};

/** The holders that are direct children of a block list: the editor's top level or a nested-blocks slot. */
const childHolders = (list: Element): Element[] => [...list.children].filter((child) => child.matches('[data-blok-element]'));

/** Draws a band for every pair of neighbours in the specimen, nested ones included. */
const drawBands = (stage: HTMLElement): void => {
  stage.querySelector('.gg-bands')?.remove();
  const layer = el('div', 'gg-bands');
  const origin = stage.getBoundingClientRect();
  const lists = [
    ...stage.querySelectorAll('[data-blok-redactor]'),
    ...stage.querySelectorAll('[data-blok-nested-blocks]'),
  ].filter((list) => shown(list));

  const pairs = lists.flatMap((list) => {
    const holders = childHolders(list)
      .map((holder) => ({ holder, box: visibleExtent(holder) }))
      .filter((entry): entry is { holder: Element; box: { top: number; bottom: number } } => entry.box !== null);

    return holders.slice(1).map((below, index) => ({ above: holders[index], below, listRect: list.getBoundingClientRect() }));
  });

  for (const { above, below, listRect } of pairs.filter((pair) => pair.below.box.top > pair.above.box.bottom)) {
    const top = above.box.bottom;
    const gap = below.box.top - top;
    const band = el('div', 'gg-band');
    // Over the text column of the two blocks, not the editor's full width.
    const columns = [above.holder, below.holder]
      .map((holder) => holder.querySelector('[data-blok-element-content]')?.getBoundingClientRect() ?? listRect);
    const left = Math.min(...columns.map((rect) => rect.left));
    const right = Math.max(...columns.map((rect) => rect.right));

    band.style.top = `${top - origin.top}px`;
    band.style.height = `${gap}px`;
    band.style.left = `${left - origin.left}px`;
    band.style.width = `${right - left}px`;
    band.append(el('span', 'gg-band__px', formatPx(gap)));
    layer.append(band);
  }
  stage.append(layer);
};

/** Where a block's own text starts: its first line box, list markers left out. */
const textStart = (holder: Element): number | null => {
  const own = textNodes(holder).filter((node) => node.parentElement?.closest('[data-blok-element]') === holder);
  const lefts = own.flatMap(lineBoxes).map((rect) => rect.left);

  return lefts.length === 0 ? null : Math.min(...lefts);
};

/** Draws a ruler from the first block's text edge to where every other block's text starts. */
const drawRulers = (stage: HTMLElement): void => {
  stage.querySelector('.gg-rulers')?.remove();
  const layer = el('div', 'gg-rulers');
  const origin = stage.getBoundingClientRect();
  const holders = [...stage.querySelectorAll('[data-blok-element]')];
  const edge = holders.length > 0 ? textStart(holders[0]) : null;

  if (edge === null) {
    return;
  }
  for (const holder of holders.slice(1)) {
    const start = textStart(holder);
    const line = textNodes(holder).flatMap(lineBoxes)[0] as DOMRect | undefined;

    if (start !== null && line !== undefined && start - edge > 0.5) {
      const ruler = el('div', 'gg-ruler');

      ruler.style.left = `${edge - origin.left}px`;
      ruler.style.width = `${start - edge}px`;
      ruler.style.top = `${line.bottom - origin.top + 1}px`;
      ruler.append(el('span', 'gg-ruler__px', formatPx(start - edge)));
      layer.append(ruler);
    }
  }
  stage.append(layer);
};

export interface Specimen {
  title: string;
  text: string;
  blocks: OutputBlockData[];
  /** Measure side to side instead of top to bottom. */
  rulers?: boolean;
  /** Mount it editable: a read-only editor hides an empty toggle's hint. */
  editable?: boolean;
}

const IMAGE = 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800';

const p = (id: string, text: string, parent?: string): OutputBlockData => ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const h = (id: string, level: number, text: string): OutputBlockData => ({ id, type: 'header', data: { text, level } });
const li = (id: string, style: string, text: string): OutputBlockData => ({ id, type: 'list', data: { text, style, checked: false } });

const TODAY = new Date().toISOString().slice(0, 10);

/** A database with one view and two rows, as Notion builds one from "/<view> view". */
const db = (id: string, view: string, title: string): OutputBlockData[] => [
  {
    id,
    type: 'database',
    data: {
      title,
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
      ],
      views: [{ id: `${id}-v`, name: view, type: view, position: 'a0', dateProperty: 'due', sorts: [], filters: [], visibleProperties: ['name'] }],
      activeViewId: `${id}-v`,
    },
    content: [`${id}-r1`, `${id}-r2`],
  },
  { id: `${id}-r1`, type: 'database-row', data: { position: 'a0', properties: { name: 'Draft the brief', due: TODAY } } },
  { id: `${id}-r2`, type: 'database-row', data: { position: 'a1', properties: { name: 'Book the room', due: TODAY } } },
];

export const SPECIMENS: Specimen[] = [
  {
    title: 'Spaces add up',
    text: 'Every block keeps a space above and below what it shows. Between two blocks the two spaces add: 10.5 under a paragraph and 33.5 over a heading 1 make 44. Margins would have kept only the larger one. An inline equation, inline code or a page mention never makes its line taller; a tall one overhangs it.',
    blocks: [
      p('a1', 'Plans for the spring release are in.'),
      h('a2', 1, 'Release plan for <code>v3.1</code>'),
      p('a3', 'Three teams own the work this time.'),
      p('a3e', 'The load grows as <span data-latex="\\sum_{i=1}^{n} x_i^2">\\sum_{i=1}^{n} x_i^2</span> with team size.'),
      p('a3f', 'Each team plans its own share.'),
      h('a4', 2, 'Scope, from <a data-blok-page-id="gap-1">Launch checklist</a>'),
      p('a5', 'Search, sharing and the new editor toolbar.'),
      h('a6', 3, 'Out of scope'),
      p('a7', 'Offline mode moves to the summer.'),
    ],
  },
  {
    title: 'Lists close up',
    text: 'Two list items of any kind sit 11px apart, line to line, at every level. Two page links sit 5px apart.',
    blocks: [
      p('b1', 'Before the launch:'),
      li('b2', 'unordered', 'Freeze the copy'),
      li('b3', 'unordered', 'Record the demo'),
      li('b4', 'ordered', 'Write the notes'),
      li('b5', 'checklist', 'Send the invite'),
      { id: 'b6', type: 'toggle', data: { text: 'Open questions' } },
      p('b7', 'Related pages:'),
      { id: 'b8', type: 'page', data: { pageId: 'gap-1', cache: { title: 'Launch checklist' } } },
      { id: 'b9', type: 'page', data: { pageId: 'gap-2', cache: { title: 'Press kit' } } },
    ],
  },
  {
    title: 'Cards, lines and media',
    text: 'Framed blocks keep 8, a divider 6, a table 16 over and 32 under. An image is 704 wide; its caption sits 7.5 under it.',
    blocks: [
      p('c1', 'A quote from the kickoff:'),
      { id: 'c2', type: 'quote', data: { text: 'Ship the small thing first.', size: 'default' } },
      { id: 'c3', type: 'callout', data: { emoji: '💡' }, content: ['c3p'] },
      p('c3p', 'Every number here is read from the page.', 'c3'),
      { id: 'c4', type: 'code', data: { code: 'yarn release 3.1.0', language: 'bash' } },
      { id: 'c5', type: 'divider', data: {} },
      { id: 'c6', type: 'table', data: { withHeadings: true, content: [['Team', 'Owner'], ['Search', 'Ana'], ['Sharing', 'Leo']] } },
      { id: 'c7', type: 'image', data: { url: IMAGE, caption: 'The view from the office' } },
      p('c8', 'That is all for now.'),
    ],
  },
  {
    title: 'Captions',
    text: 'As in Notion, a caption\'s line starts 5.95 under the video, audio card, embed or file card. From its line to the next paragraph\'s line: 22.26 after a video, 22.45 after audio or an embed, 14.45 after a file. An empty caption takes no room.',
    blocks: [
      p('g1', 'The demo, the voice-over and the slides:'),
      { id: 'g2', type: 'video', data: { url: '/samples/big-buck-bunny.mp4', width: 60, caption: 'The launch demo' } },
      p('g3', 'Recorded on Friday.'),
      { id: 'g4', type: 'audio', data: { url: '/samples/soundhelix-song-1.mp3', title: 'Voice-over', artist: 'Ana', duration: 90, caption: 'Take three' } },
      p('g5', 'Ana picked take three.'),
      { id: 'g6', type: 'embed', data: { service: 'youtube', source: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', embed: 'https://www.youtube.com/embed/aqz-KE-bpKQ', width: 580, height: 320, widthPercent: 60, caption: 'Last year\'s talk' } },
      p('g7', 'The slides are below.'),
      { id: 'g8', type: 'file', data: { url: 'https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf', fileName: 'launch-slides.pdf', size: 1016315, mimeType: 'application/pdf', caption: 'Final version' } },
      p('g9', 'That is everything.'),
    ],
  },
  {
    title: 'Containers',
    text: 'Inside a container the pairs are the page\'s pairs. A toggle\'s first child sits 4.5 under its title; 6 more follows its last child. A page link first child takes the room a toggle first child takes. A quote\'s first child sits 2.5 under the quote\'s text line, plus its own space. A heading first in a callout or a column has no extra space above.',
    blocks: [
      { id: 'd1', type: 'toggle', data: { text: 'Notes from the review', isOpen: true }, content: ['d1a', 'd1b'] },
      p('d1a', 'The toolbar needs one more pass.', 'd1'),
      p('d1b', 'Search ships behind a flag.', 'd1'),
      { id: 'd6', type: 'toggle', data: { text: 'Related pages', isOpen: true }, content: ['d6a'] },
      { id: 'd6a', type: 'page', data: { pageId: 'gap-4', cache: { title: 'Review notes' } }, parent: 'd6' },
      { id: 'd5', type: 'quote', data: { text: 'From the retro:', size: 'default' }, content: ['d5a', 'd5b'] },
      p('d5a', 'Smaller pull requests land faster.', 'd5'),
      p('d5b', 'Review the same day.', 'd5'),
      p('d2', 'Next steps:'),
      { id: 'd3', type: 'callout', data: { emoji: '📌' }, content: ['d3a', 'd3b'] },
      { id: 'd3a', type: 'header', data: { text: 'Decision', level: 3 }, parent: 'd3' },
      p('d3b', 'We ship on the 14th.', 'd3'),
      { id: 'd4', type: 'column_list', data: {}, content: ['d4a', 'd4b'] },
      { id: 'd4a', type: 'column', data: {}, parent: 'd4', content: ['d4a1', 'd4a2'] },
      { id: 'd4b', type: 'column', data: {}, parent: 'd4', content: ['d4b1', 'd4b2'] },
      { id: 'd4a1', type: 'header', data: { text: 'Before', level: 3 }, parent: 'd4a' },
      p('d4a2', 'Two weeks of review.', 'd4a'),
      { id: 'd4b1', type: 'header', data: { text: 'After', level: 3 }, parent: 'd4b' },
      p('d4b2', 'Two days.', 'd4b'),
    ],
  },
  {
    title: 'Databases',
    // Editable: a read-only database hides its New page row, which the list rule runs from.
    editable: true,
    text: 'A database keeps 5.9 above its title. Below it, numbers run text to text. A list puts its first row 18.11 under the title and its New page row 21.5 over the next line. A table\'s rows are 38 apart. A calendar keeps no room under its last week: 11 to the next line. A gallery card\'s preview is 16:9 of its width, and its name starts 11 in.',
    blocks: [
      p('db0', 'The team keeps its work in four views.'),
      ...db('dbl', 'list', 'Tasks as a list'),
      p('db1', 'The same tasks as a table:'),
      ...db('dbt', 'table', 'Tasks as a table'),
      p('db2', 'As a gallery:'),
      ...db('dbg', 'gallery', 'Tasks as a gallery'),
      p('db3', 'And on a calendar:'),
      ...db('dbc', 'calendar', 'Tasks on a calendar'),
      p('db4', 'Each view keeps its own room below.'),
    ],
  },
  {
    title: 'An empty toggle heading',
    text: 'Open and empty, a toggle heading shows a hint. As in Notion, the hint sits where a lone child would: 11 under the heading, and 28 above the next line.',
    editable: true,
    blocks: [
      p('k1', 'The plan has one open part.'),
      { id: 'k2', type: 'header', data: { text: '', level: 2, isToggleable: true, isOpen: true } },
      p('k3', 'The rest is settled.'),
    ],
  },
  {
    title: 'Nesting',
    text: 'Press Tab to put a block under the one above. A first child sits 6 closer to its parent. After the last child, each level it closes adds 6. Under a list item, list items keep closing up to 11. A column list nests like any other child.',
    blocks: [
      { ...p('n1', 'Agenda for Monday'), content: ['n1a', 'n1b'] },
      p('n1a', 'Review the launch notes.', 'n1'),
      { ...p('n1b', 'Pick the release date.', 'n1'), content: ['n1b1'] },
      p('n1b1', 'The 14th works for every team.', 'n1b'),
      { ...p('n6', 'Options:'), content: ['n6c'] },
      { id: 'n6c', type: 'column_list', data: {}, parent: 'n6', content: ['n6a', 'n6b'] },
      { id: 'n6a', type: 'column', data: {}, parent: 'n6c', content: ['n6a1'] },
      { id: 'n6b', type: 'column', data: {}, parent: 'n6c', content: ['n6b1'] },
      p('n6a1', 'Ship on the 14th.', 'n6a'),
      p('n6b1', 'Wait for the 21st.', 'n6b'),
      p('n2', 'Owners:'),
      { ...li('n3', 'unordered', 'Search'), content: ['n3a'] },
      p('n3a', 'Ana leads, Leo reviews.', 'n3'),
      li('n4', 'unordered', 'Sharing'),
      p('n5', 'That is the whole list.'),
    ],
  },
  {
    title: 'Fills hug the line',
    text: 'A background color reaches 2 past the text line on every side, with a 3 corner. It never moves a gap: two filled lines stay two plates. A list item\'s fill covers its marker or checkbox.',
    blocks: [
      p('f1', 'A plain line above.'),
      { id: 'f2', type: 'paragraph', data: { text: 'A filled paragraph.', backgroundColor: 'yellow' } },
      { id: 'f3', type: 'paragraph', data: { text: 'And the one under it.', backgroundColor: 'yellow' } },
      { id: 'f4', type: 'header', data: { text: 'A filled heading', level: 1, backgroundColor: 'blue' } },
      { id: 'f5', type: 'toggle', data: { text: 'A filled toggle', backgroundColor: 'green' } },
      { id: 'f7', type: 'list', data: { text: 'A filled bullet', style: 'unordered', backgroundColor: 'purple' } },
      { id: 'f8', type: 'list', data: { text: 'A filled numbered item', style: 'ordered', backgroundColor: 'purple' } },
      { id: 'f9', type: 'list', data: { text: 'A filled to-do', style: 'checklist', checked: false, backgroundColor: 'purple' } },
      p('f6', 'A plain line below.'),
    ],
  },
  {
    title: 'Side to side',
    text: 'Measured from the paragraph\'s text edge. A paragraph\'s child starts 30 in per level. List text starts 30 in, whatever its number, and each level adds 32. Toggle children start 2 past the title text. The quote bar sits on the text edge, its text 22 past the bar. A callout\'s card starts on the text edge. A callout\'s text starts 45 in; its emoji is 16.8px.',
    rulers: true,
    blocks: [
      { ...p('e1', 'The text edge.'), content: ['e1a'] },
      { ...p('e1a', 'A child paragraph', 'e1'), content: ['e1a1'] },
      p('e1a1', 'Its own child', 'e1a'),
      li('e2', 'unordered', 'A bullet'),
      { id: 'e3', type: 'list', data: { text: 'One level in', style: 'unordered', depth: 1 } },
      { id: 'e4', type: 'list', data: { text: 'Two levels in', style: 'unordered', depth: 2 } },
      li('e5', 'ordered', 'A numbered item'),
      li('e6', 'checklist', 'A to-do'),
      // After the to-do, so it starts its own list and shows its own number.
      { id: 'e6n', type: 'list', data: { text: 'Item ten', style: 'ordered', start: 10 } },
      { id: 'e7', type: 'toggle', data: { text: 'A toggle', isOpen: true }, content: ['e7a'] },
      p('e7a', 'Its child', 'e7'),
      { id: 'e8', type: 'quote', data: { text: 'A quote', size: 'default' } },
      { id: 'e9', type: 'page', data: { pageId: 'gap-3', cache: { title: 'A page link' } } },
      { id: 'e10', type: 'callout', data: { emoji: '💡' }, content: ['e10a'] },
      p('e10a', 'A callout', 'e10'),
    ],
  },
];

/** Kinds the pair builder offers, each one block. */
const PAIR_KINDS: Record<string, (id: string) => OutputBlockData> = {
  'Paragraph': (id) => p(id, 'A paragraph of text.'),
  'Heading 1': (id) => h(id, 1, 'Heading one'),
  'Heading 2': (id) => h(id, 2, 'Heading two'),
  'Heading 3': (id) => h(id, 3, 'Heading three'),
  'Bullet': (id) => li(id, 'unordered', 'A bullet item'),
  'Numbered': (id) => li(id, 'ordered', 'A numbered item'),
  'To-do': (id) => li(id, 'checklist', 'A to-do item'),
  'Toggle': (id) => ({ id, type: 'toggle', data: { text: 'A toggle' } }),
  'Quote': (id) => ({ id, type: 'quote', data: { text: 'A quote', size: 'default' } }),
  'Code': (id) => ({ id, type: 'code', data: { code: 'const answer = 42;', language: 'javascript' } }),
  'Divider': (id) => ({ id, type: 'divider', data: {} }),
  'Table': (id) => ({ id, type: 'table', data: { withHeadings: true, content: [['A', 'B'], ['C', 'D']] } }),
  'Page link': (id) => ({ id, type: 'page', data: { pageId: id, cache: { title: 'A page' } } }),
};

const section = (root: HTMLElement, title: string, text?: string): HTMLElement => {
  const node = el('section', 'gg-section');

  node.append(el('h2', 'gg-title', title));
  if (text !== undefined) {
    node.append(el('p', 'gg-text', text));
  }
  root.append(node);

  return node;
};

export const renderGapGallery = ({ container, mount }: { container: HTMLElement; mount: MountEditor }): GapGalleryHandle => {
  const root = el('div', 'gg');
  const stages: Array<{ stage: HTMLElement; draw: (stage: HTMLElement) => void }> = [];

  // The gap tokens are declared on [data-blok-interface] roots only.
  root.setAttribute('data-blok-interface', 'gap-gallery');
  container.append(root);
  root.append(el('h1', 'gg-heading', 'Spacing'));

  const specimen = async (parent: HTMLElement, blocks: OutputBlockData[], draw = drawBands, readOnly = true): Promise<HTMLElement> => {
    const stage = el('div', 'gg-stage');

    parent.append(stage);
    stages.push({ stage, draw });
    await mount(stage, blocks, { readOnly });
    requestAnimationFrame(() => {
      draw(stage);
      fillTable();
    });
    // Pictures load and fonts swap after the first draw. The band layer is absolute, so redrawing never resizes the stage.
    new ResizeObserver(() => draw(stage)).observe(stage);

    return stage;
  };

  for (const item of SPECIMENS) {
    void specimen(section(root, item.title, item.text), item.blocks, item.rulers === true ? drawRulers : drawBands, item.editable !== true);
  }

  // The pair builder: any two blocks, one gap.
  const pair = section(root, 'Any two blocks', 'Pick a block above and one below. The gap is the first one\'s space below plus the second one\'s space above.');
  const controls = el('div', 'gg-pair');
  const pick = (value: string): HTMLSelectElement => {
    const select = el('select', 'gg-select');

    for (const kind of Object.keys(PAIR_KINDS)) {
      select.append(new Option(kind, kind, kind === value, kind === value));
    }

    return select;
  };
  const upper = pick('Paragraph');
  const lower = pick('Heading 1');
  const pairStage = el('div', 'gg-pair__stage');

  controls.append(upper, el('span', 'gg-pair__then', 'then'), lower);
  pair.append(controls, pairStage);
  const generation = { count: 0 };
  const rebuildPair = (): void => {
    generation.count += 1;
    const own = generation.count;
    const upperBlock = PAIR_KINDS[upper.value](`u${own}`);
    const lowerBlock = PAIR_KINDS[lower.value](`l${own}`);

    pairStage.replaceChildren();
    void specimen(pairStage, [upperBlock, lowerBlock]);
  };

  upper.addEventListener('change', rebuildPair);
  lower.addEventListener('change', rebuildPair);
  rebuildPair();

  // The spaces, read from the tokens.
  const table = el('table', 'gg-table');
  const head = el('tr');

  head.append(el('th', undefined, 'Block'), el('th', undefined, 'Above'), el('th', undefined, 'Below'), el('th', undefined, 'Token'));
  section(root, 'Every block', 'Notion\'s numbers, to the text line or the card edge. Hosts can change any of them.').append(table);

  // Blok's stylesheet arrives with the first editor, so the tokens are read after it.
  const fillTable = (): void => {
    const tokens = getComputedStyle(root);
    const read = (token: string): string => formatPx(parseFloat(tokens.getPropertyValue(token)) || 0);

    table.replaceChildren(head);
    for (const row of SPACE_ROWS) {
      const line = el('tr');

      line.append(
        el('td', undefined, row.note === undefined ? row.label : `${row.label} · ${row.note}`),
        el('td', 'gg-num', read(row.above)),
        el('td', 'gg-num', read(row.below)),
        el('td', 'gg-token', row.above.replace(/-above$/, '-*'))
      );
      table.append(line);
    }
  };

  fillTable();

  const refresh = (): void => {
    fillTable();
    stages.filter(({ stage }) => stage.isConnected).forEach(({ stage, draw }) => draw(stage));
  };

  return { refresh };
};
