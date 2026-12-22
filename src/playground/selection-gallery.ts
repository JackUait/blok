/**
 * Playground page for the block selection rules: how a block gets selected, what each key does on a
 * selection, the block menu's frame, and what a new block must declare. The specimen is a real editor;
 * the readout follows `data-blok-selected`, so it shows what Blok does today.
 */
import type { OutputBlockData } from '@/types/data-formats/output-data';

import { DATA_ATTR } from '../components/constants/data-attributes';

/** The slice of a Blok instance the page drives. */
export interface SelectionEditor {
  blocks: { scrollToBlock?: (id: string, options?: { select?: boolean }) => void };
}

/** Mounts an editor with these blocks into the holder; resolves with the editor. */
export type MountSelectionEditor = (holder: HTMLElement, blocks: OutputBlockData[], options?: { readOnly: boolean }) => Promise<SelectionEditor>;

export const SELECTION_SECTIONS = [
  'Try it',
  'How a block gets selected',
  'Keys on a selection',
  'The block menu',
  'A new block must declare',
  'Not built yet',
] as const;

type SectionTitle = typeof SELECTION_SECTIONS[number];

/**
 * One row per key. `actions` names the action-table ids in blockSelectionKeys.ts the key runs;
 * an empty list means the key has its own listener outside the table.
 */
export const SELECTION_KEYS: Array<{ key: string; does: string; actions: string[] }> = [
  { key: 'A letter, "/"', does: 'Nothing. The selection stays. Space with focus on the page still scrolls it.', actions: [ 'type' ] },
  { key: 'Space', does: 'One block with a full-screen view (an image) opens it. Anything else: nothing.', actions: [ 'full-screen' ] },
  { key: 'Enter', does: 'The first block\'s own editor opens if it has one (an equation, a link or upload input). Else the caret goes to the end of its own text (code: the start). Else a new empty line goes after it and its children.', actions: [ 'enter' ] },
  { key: 'Shift+Enter', does: 'Nothing. Enter, Backspace, Delete and Tab also do nothing where editing is off.', actions: [ 'no-edit' ] },
  { key: 'Cmd+Enter', does: 'The first block that acts decides: selected to-dos flip together, toggles open or close together, any other block runs its own action (a page opens, a preview starts).', actions: [ 'activate' ] },
  { key: 'Cmd+Shift+Enter', does: 'The first block\'s own action, which a page reads as "open in a new tab".', actions: [ 'activate-new-tab' ] },
  { key: 'Backspace, Delete', does: 'Every selected block goes, in one undo step. A database asks first, a page goes to Trash with a toast, a locked block stays. Nothing is selected after.', actions: [ 'delete' ] },
  { key: 'Escape', does: 'Clears the selection. No caret comes back. The next arrow selects the block it left.', actions: [ 'escape' ] },
  { key: 'Up, Down', does: 'Selects the next block that shows, in tree order. At the page edges the selection stays. A database\'s table or list view is walked row by row: Up from the block below picks its last row, Down from the selected database its first, past the ends the database or the block after it.', actions: [ 'up', 'down' ] },
  { key: 'Escape', does: 'Clears the selection. No caret comes back. The next arrow selects the block it left; if it is gone, Up selects the last block and Down the first.', actions: [ 'escape' ] },
  { key: 'Up, Down', does: 'Selects the next block that shows, in tree order. At the page edges the selection stays.', actions: [ 'up', 'down' ] },
  { key: 'Up, Down', does: 'Selects the next block that shows, in tree order. Up from a column\'s first block selects the column list. At the page edges the selection stays.', actions: [ 'up', 'down' ] },
  { key: 'Alt+Up, Alt+Down', does: 'Selects the next sibling, skipping children.', actions: [ 'sibling-up', 'sibling-down' ] },
  { key: 'Cmd+Up, Cmd+Down', does: 'Selects the first or last top-level block of the page.', actions: [ 'first', 'last' ] },
  { key: 'Left, Right', does: 'Left closes an open toggle, else selects the parent. Right opens a closed toggle, else selects the first child. Columns and tabs are stepped through; a column list is a block of its own.', actions: [ 'left', 'right' ] },
  { key: 'Shift+Up, Shift+Down', does: 'Grows or shrinks the set at its moving end. Down never steps into children. Up from a first child takes the parent, and from a column\'s first block the column list. In a table cell the table takes the key.', actions: [ 'extend' ] },
  { key: 'Cmd+Shift+Up, Cmd+Shift+Down', does: 'Moves the set one drop slot. A container\'s edges are slots; a closed toggle is hopped over. One undo step.', actions: [] },
  { key: 'Tab, Shift+Tab', does: 'Tab nests each block under the block above it. Shift+Tab moves it out, after its parent.', actions: [ 'indent' ] },
  { key: 'Cmd+A', does: 'The next stage: the block with its children, then its container\'s blocks, then every block.', actions: [ 'select-all' ] },
  { key: 'Cmd+D', does: 'Copies go after the last selected block and become the selection. Cmd+Shift+D copies a database without its rows.', actions: [] },
  { key: 'Cmd+C, Cmd+X, Cmd+V', does: 'Copy works on a read-only page too; cut and paste do nothing there. Cut takes the blocks. Paste goes after the last selected block, and the pasted blocks become the selection.', actions: [] },
  { key: 'Ctrl+Cmd+L', does: 'One selected block: its link goes on the clipboard, with a toast. Several: nothing.', actions: [] },
  { key: 'Cmd+Shift+P', does: 'Opens Move to, when there is a page to move to.', actions: [] },
  { key: 'Cmd+/', does: 'Opens the block menu for the selection.', actions: [] },
  { key: 'Cmd+Alt+0…9', does: 'Turns every selected block: 0 text, 1–6 headings 1–6, 7 toggle, 8 code. 9 (page) does nothing yet. Cmd+Shift+5/6/7 make bulleted, numbered and to-do lists. Only when every block can turn; a callout stops it. One undo step; the blocks stay selected. Windows and Linux: Ctrl+Shift+digit.', actions: [ 'format' ] },
  { key: 'Cmd+Shift+H', does: 'The last used color on every selected block. Pressed again, it comes off.', actions: [ 'format' ] },
  { key: 'Cmd+B, I, U, Shift+S', does: 'The mark over the whole text of every selected block, only when every one takes it.', actions: [ 'format' ] },
  { key: 'Any key on a read-only page', does: 'Arrows, Shift+Up/Down, Escape and Cmd+A select as on an editable page. Every key that edits does nothing; Cmd+C still copies. Cmd+Enter opens a toggle but never checks a to-do.', actions: [] },
  { key: 'Cmd+Alt+T', does: 'Opens every toggle on the page, or closes them all when all are open. The selection does not matter.', actions: [] },
];

const ENTRIES: Array<{ way: string; result: string }> = [
  { way: 'Escape in a block\'s text', result: 'That block. From a text range: every block it covers.' },
  { way: 'Escape in a table cell, then Escape again', result: 'The cell, with a blue ring and no caret. Then its row, then the table as a block, then nothing. Arrows and Tab move a selected cell and never leave the table; Backspace empties it; Enter or a letter puts the caret at its end. On a selected row, Up and Down move it, Backspace deletes it.' },
  { way: 'Click ⋮⋮', result: 'The block, and its menu opens. On a block already in the set, the whole set stays.' },
  { way: 'A lasso drawn from beside the text', result: 'Every block the rectangle reaches, grouped by parent. From a column\'s empty area: the column list.' },
  { way: 'Click a block\'s box off its text line: the space above or below, the side band, a list marker, the quote bar, the divider line', result: 'That block, with no caret. On a block already in the set, the whole set stays. A table, a database and a page never select on a click. A part that acts (a checkbox, a link, a card) does its own thing.' },
  { way: 'Press a block\'s box and move more than 6px', result: 'The block is dragged, like a drag from ⋮⋮.' },
  { way: 'A lasso drawn from outside every block box', result: 'Every block the rectangle reaches, grouped by parent.' },
  { way: 'Shift+Up or Shift+Down at the very start or end of a text (user decision, 2026-11-10)', result: 'The blocks, not a text range.' },
  { way: 'Shift+click, Cmd+Shift+click', result: 'A range from the first block; Cmd+Shift adds or removes one block.' },
  { way: 'Cmd+A from a caret (user decision, 2026-11-12)', result: 'Three stages: the text, the block, then the next stage on each press.' },
  { way: 'Click beside a narrow picture (user decision, 2026-12-15)', result: 'The picture block. A click on the picture opens the preview.' },
  { way: 'A drop, Cmd+D, a paste, undo of a block move, a link to a block', result: 'The moved, copied or pasted blocks, or the linked block.' },
];

const MENU_FRAME = [
  'Search actions… at the top, focused when the menu opens.',
  'The title line: the block\'s kind ("Text", "Heading 2"), or "N blocks" for a mixed set.',
  'Turn into ›, then Color › where the block takes a color. Both drop out of a set where any block cannot take them.',
  'The tool\'s own rows, in blockMenu.rows order. Past five rows, Turn into and Color counted, the rest fold under More options ›. blockMenu.lead rows come before Turn into.',
  'Copy link (Ctrl+Cmd+L), or Copy links to all for a set.',
  'Duplicate (Cmd+D), Move to (Cmd+Shift+P), Delete. A page reads Delete as Move to Trash; a locked block has no Duplicate, Move to or Delete.',
];

const MUST_DECLARE: Array<{ what: string; detail: string }> = [
  { what: 'A row in test/playwright/fixtures/selection-behaviour-fixtures.ts', detail: 'How a click selects it, its parts, Enter, Cmd+Enter, Space, its menu title and first group. selection-behaviour-coverage-law.test.ts fails without it.' },
  { what: 'clickSelects = false', detail: 'Only if a click on the block\'s box must never select it (a table, a database). By default it does.' },
  { what: 'data-blok-own-click', detail: 'On every part that acts on a click and is not a link, button or field, so the click does not select the block.' },
  { what: 'onNavigationEnter', detail: 'If Enter should open the block\'s own editor. Return true when it acted.' },
  { what: 'onNavigationActivate', detail: 'If Cmd+Enter should open or start something. To-dos and toggles need none.' },
  { what: 'onNavigationEscape', detail: 'If the block holds children and should take Escape from a caret in one of them, as a table selects the cell. Return true when it took the key.' },
  { what: 'onNavigationFullScreen', detail: 'If Space should open a full-screen view.' },
  { what: 'onNavigationStep', detail: 'If the block draws rows of its own that Up and Down should walk, as a database does.' },
  { what: 'blockMenu.rows', detail: 'The tool\'s own first-group menu rows, in order. The rest go under More options.' },
  { what: 'blockMenu.titleKey', detail: 'Only when the toolbox entries do not name the block\'s kind.' },
  { what: 'The laws', detail: 'selection-entry-law.spec.ts clicks every row, selection-keys-law.spec.ts presses its keys, selection-origin-law.spec.ts checks a key does the same whatever made the selection, selection-menu-law.spec.ts opens its menu. A pending RULES id runs as test.fail(); delete it when the case is fixed.' },
];

const PENDING: string[] = [
  'E2: a click on a block\'s box off its text line selects the block. Built only around pictures, video and the breadcrumb.',
  'E9, E10: the divider line, a list marker and the quote bar select their block.',
  'E11, E12: a table and a database declare that a click never selects them.',
  'K7: Enter opens the upload or link input of a file, embed or bookmark, and does nothing on a database. Today it adds a line after them.',
  'K3, K9: Space and Cmd+Enter on an embed open its full-screen view and preview.',
  'Q2, Q3: the box click for third-party tools; a press that moves drags the block or starts the lasso.',
  'E2: the spacer\'s top and bottom room are its resize grips, so a click there does not select it yet.',
  'E10: the gap between the quote bar and its text selects the quote; Notion puts the caret there.',
  'E30: an arrow from a caret skips a block with no text, as in Notion.',
  'Q1 (C5): a column list as a block you select.',
  'Q4, Q5, Q7: Shift+arrow at a text edge, typing on a selection and the 4/5/6 digit map keep what is built until the user decides.',
  'Q6: which blocks refuse Tab children. Q8: tables. Q9: database rows in board, gallery, calendar and timeline views, and a row\'s own Page menu. Q10: menus on a read-only page. Q11: Ask AI in the block menu.',
  'C6: Cmd+/ on a selected table cell or row opens the table menu, and a selected row shows its grip.',
  'Q6: which blocks refuse Tab children. Q9: database rows. Q10: menus on a read-only page. Q11: Ask AI in the block menu.',
  'Q6: which blocks refuse Tab children. Q8, Q9: tables and database rows. Q10: whether a read-only page keeps the ⋮⋮ menu; today it offers only Copy link. Q11: Ask AI in the block menu.',
];

const SPECIMEN: OutputBlockData[] = [
  { id: 'sl-h', type: 'header', data: { text: 'Select me, then press the keys', level: 2 } },
  { id: 'sl-p', type: 'paragraph', data: { text: 'Click this line and press Escape to select it.' } },
  { id: 'sl-l1', type: 'list', data: { text: 'A to-do: Cmd+Enter checks it', style: 'checklist', checked: false } },
  { id: 'sl-l2', type: 'list', data: { text: 'A bulleted item', style: 'unordered' } },
  { id: 'sl-t', type: 'toggle', data: { text: 'A toggle: Left closes it, Right opens it', isOpen: true }, content: [ 'sl-tc' ] },
  { id: 'sl-tc', type: 'paragraph', data: { text: 'The toggle\'s child' }, parent: 'sl-t' },
  { id: 'sl-c', type: 'callout', data: { emoji: '💡' }, content: [ 'sl-cc' ] },
  { id: 'sl-cc', type: 'paragraph', data: { text: 'A callout: Enter adds a line after it' }, parent: 'sl-c' },
  { id: 'sl-d', type: 'divider', data: {} },
  { id: 'sl-k', type: 'code', data: { code: 'Enter puts the caret at the start', language: 'plain' } },
  { id: 'sl-i', type: 'image', data: { url: '/samples/soundhelix-song-1-cover.png', caption: 'Space opens it full screen', size: 'sm' } },
  { id: 'sl-e', type: 'paragraph', data: { text: 'The last line.' } },
];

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

const section = (root: HTMLElement, title: SectionTitle, text: string): HTMLElement => {
  const node = el('section', 'gg-section');
  const heading = el('h2', 'gg-title', title);

  // A named region, so tests and screen readers find each part by its heading.
  heading.id = `sl-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  node.setAttribute('aria-labelledby', heading.id);
  node.append(heading, el('p', 'gg-text', text));
  root.append(node);

  return node;
};

const table = (label: string, head: string[], rows: string[][]): HTMLTableElement => {
  const node = el('table', 'gg-table hg-table');
  const top = el('tr');

  node.setAttribute('aria-label', label);
  top.append(...head.map((cell) => el('th', undefined, cell)));
  node.append(top, ...rows.map((row) => {
    const line = el('tr');

    line.append(...row.map((cell) => el('td', undefined, cell)));

    return line;
  }));

  return node;
};

const list = (tag: 'ol' | 'ul', items: string[]): HTMLElement => {
  const node = el(tag, 'sl-list');

  node.append(...items.map((item) => el('li', undefined, item)));

  return node;
};

/** "Selected: header (sl-h), paragraph (sl-p)", in document order. */
const describeSelection = (stage: HTMLElement): string => {
  const selected = [...stage.querySelectorAll<HTMLElement>(`[${DATA_ATTR.selected}="true"]`)];

  if (selected.length === 0) {
    return 'Nothing selected';
  }

  return `Selected: ${selected.map((node) => {
    const kind = node.getAttribute(DATA_ATTR.component) ?? node.querySelector(`[${DATA_ATTR.component}]`)?.getAttribute(DATA_ATTR.component) ?? 'block';

    return `${kind} (${node.getAttribute(DATA_ATTR.id) ?? '?'})`;
  }).join(', ')}`;
};

export const renderSelectionGallery = ({ container, mount }: { container: HTMLElement; mount: MountSelectionEditor }): void => {
  const root = el('div', 'gg hg');

  // Blok's tokens are declared on [data-blok-interface] roots only.
  root.setAttribute('data-blok-interface', 'selection-gallery');
  root.setAttribute('data-blok-testid', 'selection-gallery');
  container.append(root);
  root.append(el('h1', 'gg-heading', 'Selection'));

  const live = section(root, 'Try it', 'Real blocks. Click a line and press Escape, click ⋮⋮, or press a button, then try the keys below. The line under the blocks names what is selected.');
  const bar = el('div', 'hg-bar');
  const stage = el('div', 'gg-stage');
  const status = el('p', 'hg-readout', 'Nothing selected');

  status.setAttribute('role', 'status');
  live.append(bar, stage, status);

  const ready = mount(stage, SPECIMEN, { readOnly: false });
  const select = (label: string, id: string): HTMLButtonElement => {
    const node = el('button', 'hg-btn', label);

    node.type = 'button';
    node.addEventListener('click', () => {
      void ready.then((editor) => {
        editor.blocks.scrollToBlock?.(id, { select: true });
        // Keys go to the selection only from the page, not from this button.
        node.blur();
      });
    });

    return node;
  };

  bar.append(select('Select the heading', 'sl-h'), select('Select the toggle', 'sl-t'), select('Select the image', 'sl-i'));
  new MutationObserver(() => {
    const text = describeSelection(stage);

    if (status.textContent !== text) {
      status.textContent = text;
    }
  }).observe(stage, { subtree: true, attributes: true, attributeFilter: [ DATA_ATTR.selected ] });

  section(root, 'How a block gets selected', 'Every way in today. Whatever made the selection, a key on it does the same.')
    .append(table('Ways in', [ 'Way in', 'What gets selected' ], ENTRIES.map((entry) => [ entry.way, entry.result ])));

  section(root, 'Keys on a selection', 'A key runs the first action in one ordered table whose checks pass; a key no action takes does nothing. Copy, cut, paste, Cmd+D, the move keys, Ctrl+Cmd+L, Cmd+Shift+P, Cmd+/ and Cmd+Alt+T have their own listeners. Cmd is Ctrl on Windows and Linux. A selected parent counts once, with its children.')
    .append(table('Keys on a selection', [ 'Key', 'What it does' ], SELECTION_KEYS.map((row) => [ row.key, row.does ])));

  section(root, 'The block menu', 'One menu for every block, opened by ⋮⋮, a right click or Cmd+/. Its parts, top to bottom:')
    .append(list('ol', MENU_FRAME));

  section(root, 'A new block must declare', 'A block is not done until these are in place and the laws are green.')
    .append(table('A new block must declare', [ 'What', 'Why' ], MUST_DECLARE.map((row) => [ row.what, row.detail ])));

  section(root, 'Not built yet', 'Rules from the selection lab that wait on a lane or on a user decision.')
    .append(list('ul', PENDING));
};
