import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Paragraph } from '../../../../../../src/tools';
import type { OutputBlockData } from '../../../../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Backspace at the start of a line, in every container and position the
 * nested-sibling matrix does not cover. Keys act on what the user sees,
 * content never hides or leaves its container unasked, and one undo restores
 * the document exactly.
 *
 * Tree notation: `id/type"text"@parent`, then (H) hidden, (S) selected,
 * (C) collapsed, (O) open. `paragraph` and root parents are left out.
 */

type Block = OutputBlockData;

/** Paragraph that answers BlockTool.isReadOnly with true. */
class LockedParagraph extends Paragraph {
  public isReadOnly(): boolean {
    return true;
  }
}

/** Same tool without the read-only answer: the control for the read-only rows. */
class UnlockedParagraph extends Paragraph {}

const TOOLS = { ...ALL_TOOLS, locked: LockedParagraph, unlocked: UnlockedParagraph };

const at = (parent?: string): { parent?: string } => (parent === undefined ? {} : { parent });
const kids = (content?: string[]): { content?: string[] } => (content === undefined ? {} : { content });

const Pk = (id: string, text: string, content: string[], parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, content, ...at(parent) });
const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): Block =>
  ({ id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...at(parent) });
const heading = (id: string, text: string, content: string[], open: boolean, parent?: string): Block =>
  ({ id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...at(parent) });
const callout = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'callout', data: { emoji: '' }, content, ...at(parent) });
const quote = (id: string, text: string, parent?: string, content?: string[]): Block =>
  ({ id, type: 'quote', data: { text, size: 'default' }, ...at(parent), ...kids(content) });
const item = (id: string, text: string, style: 'ordered' | 'unordered', parent?: string, content?: string[]): Block =>
  ({ id, type: 'list', data: { text, style }, ...at(parent), ...kids(content) });
const divider = (id: string, parent?: string): Block => ({ id, type: 'divider', data: {}, ...at(parent) });
const code = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'code', data: { code: text, language: 'plain' }, ...at(parent) });
const locked = (id: string, text: string, parent?: string): Block => ({ id, type: 'locked', data: { text }, ...at(parent) });
const unlocked = (id: string, text: string, parent?: string): Block => ({ id, type: 'unlocked', data: { text }, ...at(parent) });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const image = (id: string, parent?: string): Block => ({ id, type: 'image', data: { url: PNG, caption: '' }, ...at(parent) });
const bookmark = (id: string, parent?: string): Block => ({
  id,
  type: 'bookmark',
  data: { url: 'https://example.com/a', title: 'A', description: 'd', image: PNG, favicon: PNG, domain: 'example.com' },
  ...at(parent),
});
const embed = (id: string, parent?: string): Block => ({
  id,
  type: 'embed',
  data: { service: 'codepen', source: 'https://codepen.io/team/pen/abc123', embed: 'https://codepen.io/abc123?default-tab=result' },
  ...at(parent),
});
const pageLink = (id: string, parent?: string): Block => ({ id, type: 'page', data: { pageId: 'pg-1' }, ...at(parent) });
const columns = (id: string, left: string[], right: string[], parent?: string): Block[] => [
  { id, type: 'column_list', data: {}, content: [`${id}1`, `${id}2`], ...at(parent) },
  { id: `${id}1`, type: 'column', data: {}, parent: id, content: left },
  { id: `${id}2`, type: 'column', data: {}, parent: id, content: right },
];
const tabs = (id: string, first: string[], second: string[], parent?: string): Block[] => [
  { id, type: 'tabs', data: {}, content: [`${id}1`, `${id}2`], ...at(parent) },
  { id: `${id}1`, type: 'tab', data: { title: 'Alpha' }, parent: id, content: first },
  { id: `${id}2`, type: 'tab', data: { title: 'Beta' }, parent: id, content: second },
];
const table = (id: string, cells: [string, string, string, string], parent?: string): Block[] => [
  {
    id,
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: [cells[0]] }, { blocks: [cells[1]] }],
        [{ blocks: [cells[2]] }, { blocks: [cells[3]] }],
      ],
    },
    content: [...cells],
    ...at(parent),
  },
];

const database = (id: string, rows: Array<{ id: string; title: string; body?: string[] }>, parent?: string): Block[] => [
  {
    id,
    type: 'database',
    data: {
      schema: [{ id: 'nm', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: rows.map(row => row.id),
    ...at(parent),
  },
  ...rows.map((row, index) => ({
    id: row.id,
    type: 'database-row',
    parent: id,
    data: { properties: { nm: row.title }, position: `a${index}` },
    ...kids(row.body),
  })),
];

const holderOf = (root: HTMLElement, id: string): HTMLElement => {
  const holder = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (holder === null) {
    throw new Error(`no holder ${id}`);
  }

  return holder;
};

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

/** The DOM point `offset` characters into `root`'s text. */
const pointAt = (root: HTMLElement, offset: number): [Node, number] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = offset;

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;

    if (left <= length) {
      return [node, left];
    }
    left -= length;
  }

  return [root, root.childNodes.length];
};

/**
 * Presses `key` in block `id`. The caret sits at the start, or the text
 * selection runs from `select[0]` to `select[1]`.
 */
const press = async (root: HTMLElement, id: string, options: { key?: string; select?: [number, number] } = {}): Promise<KeyboardEvent> => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  if (options.select === undefined) {
    range.selectNodeContents(editable);
    range.collapse(true);
  } else {
    range.setStart(...pointAt(editable, options.select[0]));
    range.setEnd(...pointAt(editable, options.select[1]));
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  const event = new KeyboardEvent('keydown', { key: options.key ?? 'Backspace', bubbles: true, cancelable: true });

  editable.dispatchEvent(event);
  await settle();

  return event;
};

const textOf = (data: Record<string, unknown>): string => {
  const raw = data.text ?? data.code ?? data.title ?? '';

  if (Array.isArray(raw)) {
    return raw.map(run => (run as { text?: string }).text ?? '').join('');
  }

  return typeof raw === 'string' ? raw : '';
};

const ownToggleState = (holder: HTMLElement | null): string => {
  const marker = Array.from(holder?.querySelectorAll('[data-blok-toggle-open]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  if (marker === undefined) {
    return '';
  }

  return marker.getAttribute('data-blok-toggle-open') === 'false' ? '(C)' : '(O)';
};

/** Hidden itself or inside anything hidden: an inactive tab, a collapsed toggle, the database layout pool. */
const isHidden = (holder: HTMLElement): boolean => holder.closest('[hidden], .hidden') !== null;

/** Read from the Yjs model: save() skips an empty root paragraph. */
const tree = async (b: Booted): Promise<string> => {
  await settle();

  return b.editor.module.yjsManager.toJSON().map(block => {
    const id = block.id ?? '';
    const holder = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
    const hidden = holder !== null && isHidden(holder) ? '(H)' : '';
    const selected = holder?.getAttribute('data-blok-selected') === 'true' ? '(S)' : '';
    const type = block.type === 'paragraph' ? '' : `/${block.type}`;
    const parent = typeof block.parent === 'string' ? `@${block.parent}` : '';

    return `${id}${type}"${textOf(block.data)}"${parent}${hidden}${selected}${ownToggleState(holder)}`;
  }).join(' ');
};

/** `id|text before the caret`, or `none`. */
const caret = (): string => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const holder = element?.closest<HTMLElement>('[data-blok-id]') ?? null;

  if (holder === null || anchor === null) {
    return 'none';
  }
  const editable = Array.from(holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(candidate => candidate.closest('[data-blok-id]') === holder && candidate.contains(anchor));

  if (editable === undefined) {
    return `${holder.getAttribute('data-blok-id') ?? ''}|?`;
  }
  const before = document.createRange();

  before.selectNodeContents(editable);
  before.setEnd(anchor, selection?.anchorOffset ?? 0);

  return `${holder.getAttribute('data-blok-id') ?? ''}|${before.toString()}`;
};

interface Outcome {
  tree: string;
  caret: string;
  /** The Yjs model as `id/type"text"`: save() skips empty root paragraphs. */
  model: string;
}

/** Runs Backspace as one gesture, checks exact undo/redo, returns the state right after. */
const backspaceUndoable = async (b: Booted, id: string): Promise<Outcome> => {
  const outcome: Outcome = { tree: '', caret: '', model: '' };

  await expectExactUndo(b, async () => {
    await press(b.root, id);
    outcome.caret = caret();
    outcome.tree = await tree(b);
    outcome.model = b.editor.module.yjsManager.toJSON()
      .map(block => `${block.id ?? ''}/${block.type}"${textOf(block.data)}"`)
      .join(' ');
  });

  return outcome;
};

/** Backspace that must change nothing and leave nothing to undo. */
const backspaceNoop = async (b: Booted, id: string, options: { select?: [number, number] } = {}): Promise<{ event: KeyboardEvent; caret: string }> => {
  const before = await tree(b);
  const event = await press(b.root, id, options);
  const where = caret();

  b.editor.module.yjsManager.stopCapturing();
  expect(await tree(b)).toBe(before);
  expect(b.editor.history.canUndo()).toBe(false);

  return { event, caret: where };
};

describe('sweep A: Backspace at the start of a line', () => {
  let booted: Booted | undefined;
  const boot = async (blocks: Block[]): Promise<Booted> => {
    booted = await bootExact(blocks, { tools: TOOLS });

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('control', () => {
    it('A-control-empty-after-line: an empty line after a line goes; the caret lands at the end of that line', async () => {
      const b = await boot([P('a', 'above'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('a"above"');
      // jsdom drops an END caret's offset; only the block is checked for removal paths.
      expect(out.caret).toMatch(/^a\|/);
    });
  });

  describe('quotes', () => {
    it('A-quote-with-children: a quote with nested lines turns into text and keeps them', async () => {
      const b = await boot([P('a', 'above'), quote('q', 'said', undefined, ['n']), P('n', 'nested', 'q')]);
      const out = await backspaceUndoable(b, 'q');

      expect(out.tree).toBe('a"above" q"said" n"nested"@q');
    });

    it('A-quote-root: a quote with text turns into a paragraph, keeping its text', async () => {
      const b = await boot([P('a', 'above'), quote('q', 'said')]);
      const out = await backspaceUndoable(b, 'q');

      expect(out.tree).toBe('a"above" q"said"');
      expect(out.caret).toBe('q|');
    });

    it('A-quote-first-in-open-toggle: a quote first in an open toggle joins the title; the later lines stay in the toggle', async () => {
      const b = await boot([toggle('t', 'T', ['q', 'k'], true), quote('q', 'said', 't'), P('k', 'kid', 't')]);
      const out = await backspaceUndoable(b, 'q');

      expect(out.tree).toBe('t/toggle"Tsaid"(O) k"kid"@t');
      expect(out.caret).toBe('t|T');
    });

    it('A-line-after-quote-with-child: a line after a quote with a nested line joins that nested line', async () => {
      const b = await boot([quote('q', 'said', undefined, ['n']), P('n', 'nested', 'q'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('q/quote"said" n"nestedtail"@q');
      expect(out.caret).toBe('n|nested');
    });

    it('A-first-child-of-quote: Backspace on the first line nested in a quote joins the quote; the next line stays nested', async () => {
      const b = await boot([quote('q', 'said', undefined, ['n', 'm']), P('n', 'nested', 'q'), P('m', 'more', 'q')]);
      const out = await backspaceUndoable(b, 'n');

      expect(out.tree).toBe('q/quote"saidnested" m"more"@q');
      expect(out.caret).toBe('q|said');
    });

    it('A-line-after-quote-collapsed-toggle-child: a line after a quote whose nested last line is a collapsed toggle joins the toggle title', async () => {
      const b = await boot([quote('q', 'said', undefined, ['t']), toggle('t', 'T', ['k'], false, 'q'), P('k', 'kid', 't'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('q/quote"said" t/toggle"Ttail"@q(C) k"kid"@t(H)');
      expect(out.caret).toBe('t|T');
    });
  });

  describe('list items', () => {
    it('A-list-root-after-collapsed-toggle: a root list item after a collapsed toggle turns into text, not into the toggle', async () => {
      const b = await boot([toggle('t', 'T', ['k'], false), P('k', 'kid', 't'), item('li', 'one', 'ordered')]);
      const out = await backspaceUndoable(b, 'li');

      expect(out.tree).toBe('t/toggle"T"(C) k"kid"@t(H) li"one"');
      expect(out.caret).toBe('li|');
    });

    it('A-list-nested-item: a nested numbered item outdents one level and stays a list item', async () => {
      const b = await boot([item('l1', 'one', 'ordered', undefined, ['l2']), item('l2', 'two', 'ordered', 'l1'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'l2');

      expect(out.tree).toBe('l1/list"one" l2/list"two" x"tail"');
      expect(out.caret).toBe('l2|');
    });

    it('A-list-first-in-callout: a list item first in a callout turns into text and stays in the callout', async () => {
      const b = await boot([callout('co', ['li', 'k']), item('li', 'one', 'unordered', 'co'), P('k', 'kid', 'co')]);
      const out = await backspaceUndoable(b, 'li');

      expect(out.tree).toBe('co/callout"" li"one"@co k"kid"@co');
    });

    it('A-line-after-list-with-nested-item: a line after a list whose last item has a nested item joins the nested item', async () => {
      const b = await boot([item('l1', 'one', 'unordered', undefined, ['l2']), item('l2', 'two', 'unordered', 'l1'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('l1/list"one" l2/list"twotail"@l1');
      expect(out.caret).toBe('l2|two');
    });

    it('A-line-after-list-item-in-collapsed-toggle: a line after a list item whose child is a collapsed toggle joins the toggle title', async () => {
      const b = await boot([item('l1', 'one', 'unordered', undefined, ['t']), toggle('t', 'T', ['k'], false, 'l1'), P('k', 'kid', 't'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('l1/list"one" t/toggle"Ttail"@l1(C) k"kid"@t(H)');
    });
  });

  describe('toggleable headings', () => {
    it('A-heading-collapsed-root: a line after a collapsed toggle heading joins its title; the child stays hidden', async () => {
      const b = await boot([heading('h', 'Head', ['k'], false), P('k', 'kid', 'h'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Headtail"(C) k"kid"@h(H)');
      expect(out.caret).toBe('h|Head');
    });

    it('A-heading-collapsed-empty-child-root: a line with text after a collapsed heading with an empty child never touches the child', async () => {
      const b = await boot([heading('h', 'Head', ['k'], false), P('k', '', 'h'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Headtail"(C) k""@h(H)');
    });

    it('A-heading-collapsed-empty-line: an empty line after a collapsed heading goes; the caret lands at the end of the title', async () => {
      const b = await boot([heading('h', 'Head', ['k'], false), P('k', 'kid', 'h'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Head"(C) k"kid"@h(H)');
      expect(out.caret).toMatch(/^h\|/);
    });

    it('A-heading-open-root: a line after an open toggle heading joins its last child', async () => {
      const b = await boot([heading('h', 'Head', ['k'], true), P('k', 'kid', 'h'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Head"(O) k"kidtail"@h');
      expect(out.caret).toBe('k|kid');
    });

    it('A-heading-collapsed-in-callout: a line in a callout after a collapsed heading joins the heading title', async () => {
      const b = await boot([callout('co', ['h', 'x']), heading('h', 'Head', ['k'], false, 'co'), P('k', 'kid', 'h'), P('x', 'tail', 'co')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" h/header"Headtail"@co(C) k"kid"@h(H)');
      expect(out.caret).toBe('h|Head');
    });

    it('A-heading-collapsed-in-open-toggle: a line after a collapsed heading inside an open toggle joins the heading title', async () => {
      const b = await boot([toggle('t', 'T', ['h', 'x'], true), heading('h', 'Head', ['k'], false, 't'), P('k', 'kid', 'h'), P('x', 'tail', 't')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(O) h/header"Headtail"@t(C) k"kid"@h(H)');
    });

    it('A-heading-first-child-of-open-heading: the first line of an open heading joins its title; the later lines stay in it', async () => {
      const b = await boot([heading('h', 'Head', ['k', 'm'], true), P('k', 'kid', 'h'), P('m', 'more', 'h')]);
      const out = await backspaceUndoable(b, 'k');

      expect(out.tree).toBe('h/header"Headkid"(O) m"more"@h');
      expect(out.caret).toBe('h|Head');
    });

    it('A-heading-collapsed-unfold: a collapsed heading after a line becomes a plain heading; its children show under it (lab 2 card 4)', async () => {
      const b = await boot([P('a', 'above'), heading('h', 'Head', ['k'], false), P('k', 'kid', 'h')]);
      const out = await backspaceUndoable(b, 'h');

      expect(out.tree).toBe('a"above" h/header"Head" k"kid"@h');
      expect(out.caret).toBe('h|');
    });

    it('A-collapsed-heading-after-open-toggle: a collapsed heading after an open toggle becomes a plain heading; its children show under it (lab 2 card 4)', async () => {
      const b = await boot([toggle('t', 'T', ['k'], true), P('k', 'kid', 't'), heading('h', 'Head', ['m'], false), P('m', 'milk', 'h')]);
      const out = await backspaceUndoable(b, 'h');

      expect(out.tree).toBe('t/toggle"T"(O) k"kid"@t h/header"Head" m"milk"@h');
      expect(out.caret).toBe('h|');
    });

    it('A-collapsed-heading-after-collapsed-toggle: a collapsed heading after a collapsed toggle becomes a plain heading; its children show under it (lab 2 card 4)', async () => {
      const b = await boot([toggle('t', 'T', ['k'], false), P('k', 'kid', 't'), heading('h', 'Head', ['m'], false), P('m', 'milk', 'h')]);
      const out = await backspaceUndoable(b, 'h');

      expect(out.tree).toBe('t/toggle"T"(C) k"kid"@t(H) h/header"Head" m"milk"@h');
      expect(out.caret).toBe('h|');
    });

    it('A-empty-after-empty-collapsed-heading: an empty line after an empty collapsed heading goes; the heading and its hidden child stay', async () => {
      const b = await boot([heading('h', '', ['k'], false), P('k', 'kid', 'h'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header""(C) k"kid"@h(H)');
      expect(out.caret).toMatch(/^h\|/);
    });

    it('A-toggle-collapsed-to-text: Backspace at the start of a collapsed toggle turns it into text and its children show', async () => {
      const b = await boot([P('a', 'above'), toggle('t', 'T', ['k'], false), P('k', 'kid', 't')]);
      const out = await backspaceUndoable(b, 't');

      expect(out.tree).toBe('a"above" t"T" k"kid"@t');
      expect(out.caret).toBe('t|');
    });
  });

  describe('a line first in its container', () => {
    it('A-first-in-callout-text: the first line of a callout with text and siblings stays put', async () => {
      const b = await boot([P('a', 'above'), callout('co', ['k', 'm']), P('k', 'kid', 'co'), P('m', 'more', 'co')]);
      const { event, caret: where } = await backspaceNoop(b, 'k');

      expect(event.defaultPrevented).toBe(true);
      expect(where).toBe('k|');
    });

    it('A-first-in-callout-empty: an empty first line of a callout with siblings goes; the caret moves to the next line', async () => {
      const b = await boot([callout('co', ['k', 'm']), P('k', '', 'co'), P('m', 'more', 'co')]);
      const out = await backspaceUndoable(b, 'k');

      expect(out.tree).toBe('co/callout"" m"more"@co');
      expect(out.caret).toBe('m|');
    });

    it('A-sole-empty-in-callout: the sole empty line of a callout turns the callout into an empty line', async () => {
      const b = await boot([P('a', 'above'), callout('co', ['k']), P('k', '', 'co')]);
      const out = await backspaceUndoable(b, 'k');

      // save() skips an empty root paragraph, so the model is read too.
      expect(out.model).toBe('a/paragraph"above" co/paragraph""');
      expect(out.caret).toBe('co|');
    });

    it('A-first-in-column-text: the first line of a column with text stays put', async () => {
      const b = await boot([...columns('cl', ['a'], ['b', 'c']), P('a', 'left', 'cl1'), P('b', 'right', 'cl2'), P('c', 'more', 'cl2')]);
      const { caret: where } = await backspaceNoop(b, 'b');

      expect(where).toBe('b|');
    });

    it('A-sole-empty-in-column: the sole empty line of a column removes the column and unwraps the columns', async () => {
      const b = await boot([...columns('cl', ['a'], ['b']), P('a', 'left', 'cl1'), P('b', '', 'cl2')]);
      const out = await backspaceUndoable(b, 'b');

      expect(out.tree).toBe('a"left"');
    });

    it('A-first-in-tab-text: the first line of a tab with text stays in the tab', async () => {
      const b = await boot([...tabs('tb', ['a', 'a2'], ['b']), P('a', 'alpha', 'tb1'), P('a2', 'more', 'tb1'), P('b', 'beta', 'tb2')]);
      const { caret: where } = await backspaceNoop(b, 'a');

      expect(where).toBe('a|');
    });

    it('A-first-in-tab-empty: an empty first line of a tab with siblings goes, caret to the next line in the tab', async () => {
      const b = await boot([...tabs('tb', ['a', 'a2'], ['b']), P('a', '', 'tb1'), P('a2', 'more', 'tb1'), P('b', 'beta', 'tb2')]);
      const out = await backspaceUndoable(b, 'a');

      expect(out.tree).toContain('a2"more"@tb1');
      expect(out.tree).not.toContain('a""');
      expect(out.caret).toBe('a2|');
    });

    it('A-sole-empty-in-tab: the sole empty line of a tab stays (a tab is never left with no line)', async () => {
      const b = await boot([...tabs('tb', ['a'], ['b']), P('a', '', 'tb1'), P('b', 'beta', 'tb2')]);

      await backspaceNoop(b, 'a');
    });

    it('A-first-in-open-toggle-empty-sole: the sole empty line of an open toggle stays', async () => {
      const b = await boot([toggle('t', 'T', ['k'], true), P('k', '', 't')]);

      await backspaceNoop(b, 'k');
    });

    it('A-first-in-open-toggle-with-siblings: the first line of an open toggle joins its title; the later lines stay in the toggle', async () => {
      const b = await boot([toggle('t', 'T', ['k', 'm'], true), P('k', 'kid', 't'), P('m', 'more', 't'), P('z', 'after')]);
      const out = await backspaceUndoable(b, 'k');

      expect(out.tree).toBe('t/toggle"Tkid"(O) m"more"@t z"after"');
      expect(out.caret).toBe('t|T');
    });

    it('A-first-in-nested-paragraph: the first indented line under a paragraph outdents one level', async () => {
      const b = await boot([Pk('a', 'parent', ['k', 'm']), P('k', 'kid', 'a'), P('m', 'more', 'a')]);
      const out = await backspaceUndoable(b, 'k');

      expect(out.tree).toBe('a"parent" k"kid" m"more"@k');
      expect(out.caret).toBe('k|');
    });

    it('A-first-in-table-cell-2: the first line of the second cell stays (never merges into the first cell)', async () => {
      const b = await boot([...table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A1', 'tbl'), P('c2', 'B1', 'tbl'), P('c3', 'A2', 'tbl'), P('c4', 'B2', 'tbl')]);

      await backspaceNoop(b, 'c2');
    });

    it('A-first-in-table-cell-1: the first line of the first cell stays', async () => {
      const b = await boot([P('a', 'above'), ...table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A1', 'tbl'), P('c2', 'B1', 'tbl'), P('c3', 'A2', 'tbl'), P('c4', 'B2', 'tbl')]);

      await backspaceNoop(b, 'c1');
    });

    it('A-empty-first-in-table-cell: an empty first line of a cell stays (the cell keeps a line)', async () => {
      const b = await boot([...table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A1', 'tbl'), P('c2', '', 'tbl'), P('c3', 'A2', 'tbl'), P('c4', 'B2', 'tbl')]);

      await backspaceNoop(b, 'c2');
    });
  });

  describe('callout as first or last child', () => {
    it('A-line-after-callout-last-in-open-toggle: a root line after an open toggle ending in a callout joins the callout\'s last line', async () => {
      const b = await boot([toggle('t', 'T', ['co'], true), callout('co', ['k'], 't'), P('k', 'kid', 'co'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(O) co/callout""@t k"kidtail"@co');
      expect(out.caret).toBe('k|kid');
    });

    it('A-callout-first-in-toggle-first-line: the first line of a callout that is first in a toggle stays put', async () => {
      const b = await boot([toggle('t', 'T', ['co', 'm'], true), callout('co', ['k', 'k2'], 't'), P('k', 'kid', 'co'), P('k2', 'kid2', 'co'), P('m', 'more', 't')]);

      await backspaceNoop(b, 'k');
    });

    it('A-line-after-callout-in-column: a line in a column after a callout joins the callout\'s last line', async () => {
      const b = await boot([...columns('cl', ['co', 'x'], ['b']), callout('co', ['k'], 'cl1'), P('k', 'kid', 'co'), P('x', 'tail', 'cl1'), P('b', 'right', 'cl2')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('k"kidtail"@co');
      expect(out.tree).not.toContain('x"');
    });
  });

  describe('a container whose last child is not text', () => {
    const leaves: Array<[string, (id: string, parent?: string) => Block, string]> = [
      ['divider', divider, 'divider'],
      ['image', image, 'image'],
      ['bookmark', bookmark, 'bookmark'],
      ['embed', embed, 'embed'],
      ['page', pageLink, 'page'],
    ];

    for (const [name, make, type] of leaves) {
      it(`A-after-callout-ending-in-${name}: a line with text after a callout ending in a ${name} selects the ${name}`, async () => {
        const b = await boot([callout('co', ['k', 'z']), P('k', 'kid', 'co'), make('z', 'co'), P('x', 'tail')]);
        const before = await tree(b);

        await press(b.root, 'x');
        b.editor.module.yjsManager.stopCapturing();

        expect(await tree(b)).toBe(before.replace(new RegExp(`(z/${type}"[^"]*"@co)`), '$1(S)'));
        expect(b.editor.history.canUndo()).toBe(false);
      });
    }

    // The image has its own row below, with the caret check.
    for (const [name, make, type] of leaves.filter(([leaf]) => leaf !== 'image')) {
      it(`A-empty-after-callout-ending-in-${name}: an empty line after a callout ending in a ${name} goes and selects the ${name}`, async () => {
        const b = await boot([callout('co', ['k', 'z']), P('k', 'kid', 'co'), make('z', 'co'), P('x', '')]);
        const out = await backspaceUndoable(b, 'x');

        expect(out.tree).toMatch(new RegExp(`^co/callout"" k"kid"@co z/${type}"[^"]*"@co\\(S\\)$`));
      });
    }

    // Same as Delete before an image (user decision).
    it('A-empty-after-root-image: an empty line after a root image goes and selects the image, no caret in its caption', async () => {
      const b = await boot([P('a', 'above'), image('z'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('a"above" z/image""(S)');
      expect(out.caret).toBe('none');
    });

    it('A-empty-after-callout-ending-in-image: the line goes and selects the image, same as at the root', async () => {
      const b = await boot([callout('co', ['k', 'z']), P('k', 'kid', 'co'), image('z', 'co'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" k"kid"@co z/image""@co(S)');
      expect(out.caret).toBe('none');
    });

    it('A-empty-after-root-divider: an empty line after a root divider goes and selects the divider', async () => {
      const b = await boot([P('a', 'above'), divider('z'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('a"above" z/divider""(S)');
    });

    it('A-after-toggle-ending-in-code: a line after an open toggle ending in a code block does what it does after a root code block', async () => {
      const root = await boot([code('z', 'let a'), P('x', 'tail')]);
      const rootBefore = await tree(root);

      await press(root.root, 'x');
      const rootAfter = (await tree(root)).replace(/@t\b/g, '');

      await root.destroy();
      booted = undefined;

      const b = await boot([toggle('t', 'T', ['z'], true), code('z', 'let a', 't'), P('x', 'tail')]);

      await press(b.root, 'x');
      const nested = (await tree(b)).replace('t/toggle"T"(O) ', '').replace(/@t\b/g, '');

      expect(rootBefore).toBe('z/code"let a" x"tail"');
      expect(nested).toBe(rootAfter);
    });
  });

  describe('code block', () => {
    // User decision: Backspace at the start of a code block does nothing.
    it('A-code-start: Backspace at the start of a code block does nothing', async () => {
      const b = await boot([P('a', 'above'), code('z', 'let a')]);
      const out = await backspaceNoop(b, 'z');

      expect(out.event.defaultPrevented).toBe(true);
      expect(out.caret).toBe('z|');
    });

    it('A-code-start-in-toggle: a code block after the last line of an open toggle does nothing too', async () => {
      const b = await boot([toggle('t', 'T', ['k', 'z'], true), P('k', 'kid', 't'), code('z', 'let a', 't')]);
      const out = await backspaceNoop(b, 'z');

      expect(out.caret).toBe('z|');
    });
  });

  describe('read-only blocks', () => {
    it('A-control-after-unlocked: the same fixture without the read-only answer merges', async () => {
      const b = await boot([unlocked('lk', 'frozen'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('lk/unlocked"frozentail"');
    });

    it('A-control-after-toggle-ending-unlocked: the same nested fixture without the read-only answer merges', async () => {
      const b = await boot([toggle('t', 'T', ['lk'], true), unlocked('lk', 'frozen', 't'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(O) lk/unlocked"frozentail"@t');
    });

    it('A-control-empty-unlocked-above: an empty block above without the read-only answer takes the text', async () => {
      const b = await boot([unlocked('lk', ''), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('lk/unlocked"tail"');
    });

    it('A-control-in-unlocked: Backspace at the start of the same block without the read-only answer merges it up', async () => {
      const b = await boot([P('a', 'above'), unlocked('lk', 'frozen')]);
      const out = await backspaceUndoable(b, 'lk');

      expect(out.tree).toBe('a"abovefrozen"');
    });

    it('A-after-locked: a line after a read-only block does not merge into it', async () => {
      const b = await boot([locked('lk', 'frozen'), P('x', 'tail')]);

      await backspaceNoop(b, 'x');
    });

    it('A-after-toggle-ending-locked: a line after an open toggle ending in a read-only line does not merge into it', async () => {
      const b = await boot([toggle('t', 'T', ['lk'], true), locked('lk', 'frozen', 't'), P('x', 'tail')]);

      await backspaceNoop(b, 'x');
    });

    it('A-empty-after-locked: an empty line after a read-only block goes; the read-only block is unchanged', async () => {
      const b = await boot([locked('lk', 'frozen'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('lk/locked"frozen"');
    });

    it('A-in-locked: Backspace at the start of a read-only block changes nothing', async () => {
      const b = await boot([P('a', 'above'), locked('lk', 'frozen')]);

      await backspaceNoop(b, 'lk');
    });

    it('A-empty-locked-above: a line after an empty read-only block never removes it', async () => {
      const b = await boot([locked('lk', ''), P('x', 'tail')]);

      await backspaceNoop(b, 'x');
    });

    it('A-in-locked-container: Backspace on a line inside a read-only block changes nothing', async () => {
      const b = await boot([{ id: 'lk', type: 'locked', data: { text: 'frozen' }, content: ['k', 'm'] }, P('k', 'kid', 'lk'), P('m', 'more', 'lk')]);

      await backspaceNoop(b, 'm');
      await backspaceNoop(b, 'k');
    });
  });

  describe('nested two and three levels', () => {
    it('A-three-deep-open: a root line after toggle > toggle > callout joins the deepest last line', async () => {
      const b = await boot([
        toggle('t1', 'T1', ['t2'], true), toggle('t2', 'T2', ['co'], true, 't1'), callout('co', ['k'], 't2'), P('k', 'deep', 'co'), P('x', 'tail'),
      ]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t1/toggle"T1"(O) t2/toggle"T2"@t1(O) co/callout""@t2 k"deeptail"@co');
      expect(out.caret).toBe('k|deep');
    });

    it('A-open-toggle-ending-collapsed-toggle: a root line after an open toggle whose last child is collapsed joins the collapsed title', async () => {
      const b = await boot([toggle('t1', 'T1', ['t2'], true), toggle('t2', 'T2', ['k'], false, 't1'), P('k', 'kid', 't2'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t1/toggle"T1"(O) t2/toggle"T2tail"@t1(C) k"kid"@t2(H)');
      expect(out.caret).toBe('t2|T2');
    });

    it('A-collapsed-outer-hides-open-inner: a root line after a collapsed toggle holding an open toggle joins the outer title', async () => {
      const b = await boot([toggle('t1', 'T1', ['t2'], false), toggle('t2', 'T2', ['k'], true, 't1'), P('k', 'kid', 't2'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toMatch(/^t1\/toggle"T1tail"\(C\) /);
      expect(out.tree).toContain('k"kid"@t2(H)');
      expect(out.caret).toBe('t1|T1');
    });

    it('A-column-callout-collapsed: a line in a callout in a column after a collapsed toggle joins the toggle title', async () => {
      const b = await boot([
        ...columns('cl', ['co'], ['b']), callout('co', ['t', 'x'], 'cl1'), toggle('t', 'T', ['k'], false, 'co'), P('k', 'kid', 't'), P('x', 'tail', 'co'), P('b', 'right', 'cl2'),
      ]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('t/toggle"Ttail"@co(C) k"kid"@t(H)');
      expect(out.caret).toBe('t|T');
    });

    it('A-indented-three-deep: a root line after a paragraph with a two-deep indented chain joins the deepest line', async () => {
      const b = await boot([Pk('a', 'a', ['b1']), Pk('b1', 'b', ['c1'], 'a'), P('c1', 'c', 'b1'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('a"a" b1"b"@a c1"ctail"@b1');
    });
  });

  describe('tabs', () => {
    it('A-after-tabs-text: a line with text after tabs joins the open tab\'s last line, never the hidden tab', async () => {
      const b = await boot([...tabs('tb', ['a'], ['b']), P('a', 'alpha', 'tb1'), P('b', 'beta', 'tb2'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('a"alphatail"@tb1');
      expect(out.tree).toContain('b"beta"@tb2(H)');
      expect(out.caret).toBe('a|alpha');
    });

    it('A-tab-line-after-collapsed-toggle: a line in a tab after a collapsed toggle joins the toggle title', async () => {
      const b = await boot([...tabs('tb', ['t', 'x'], ['b']), toggle('t', 'T', ['k'], false, 'tb1'), P('k', 'kid', 't'), P('x', 'tail', 'tb1'), P('b', 'beta', 'tb2')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('t/toggle"Ttail"@tb1(C) k"kid"@t(H)');
    });

    it('A-callout-after-tabs-empty: an empty line in a callout after tabs lands in the open tab', async () => {
      const b = await boot([callout('co', ['tb', 'x']), ...tabs('tb', ['a'], ['b'], 'co'), P('a', 'alpha', 'tb1'), P('b', 'beta', 'tb2'), P('x', '', 'co')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).not.toContain('x"');
      expect(out.caret).toMatch(/^a\|/);
    });
  });

  describe('databases', () => {
    const POOL = [P('b1', 'first', 'r1'), P('b2', 'second', 'r1')];
    const rows = [{ id: 'r1', title: 'One', body: ['b1', 'b2'] }, { id: 'r2', title: 'Two' }];

    const clickOpen = async (b: Booted, rowId: string, bodyId: string): Promise<void> => {
      expect(isHidden(holderOf(b.root, bodyId))).toBe(true);
      b.root.querySelector(`[data-row-id="${rowId}"] [data-blok-database-table-open]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      expect(isHidden(holderOf(b.root, bodyId))).toBe(false);
    };

    it('A-text-after-database: a line with text after a database selects it; nothing moves', async () => {
      const b = await boot([...database('db', rows), ...POOL, P('x', 'tail')]);
      const before = await tree(b);

      await press(b.root, 'x');
      b.editor.module.yjsManager.stopCapturing();

      expect(await tree(b)).toBe(before.replace('db/database""', 'db/database""(S)'));
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('A-empty-after-database: an empty line after a database goes and the database is selected', async () => {
      const b = await boot([...database('db', rows), ...POOL, P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('db/database""(S)');
      expect(out.tree).toContain('b2"second"@r1');
      expect(out.tree).not.toContain('x""');
    });

    it('A-children-after-database: a line with children after a database selects it; nothing moves', async () => {
      const b = await boot([...database('db', rows), ...POOL, Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const before = await tree(b);

      await press(b.root, 'x');
      b.editor.module.yjsManager.stopCapturing();

      expect(await tree(b)).toBe(before.replace('db/database""', 'db/database""(S)'));
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('A-callout-line-after-database: a callout line after a database in the callout selects the database', async () => {
      const b = await boot([callout('co', ['db', 'x']), ...database('db', rows, 'co'), ...POOL, P('x', 'tail', 'co')]);
      const before = await tree(b);

      await press(b.root, 'x');
      b.editor.module.yjsManager.stopCapturing();

      expect(await tree(b)).toBe(before.replace('db/database""@co', 'db/database""@co(S)'));
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('A-row-body-second-line: in an open row page, the second body line joins the first', async () => {
      const b = await boot([...database('db', rows), ...POOL, P('x', 'tail')]);

      await clickOpen(b, 'r1', 'b1');
      const out = await backspaceUndoable(b, 'b2');

      expect(out.tree).toContain('b1"firstsecond"@r1');
      expect(out.tree).not.toContain('b2"');
      expect(out.caret).toBe('b1|first');
    });

    it('A-row-body-first-line: in an open row page, the first body line with text stays in the page', async () => {
      const b = await boot([...database('db', rows), ...POOL, P('x', 'tail')]);

      await clickOpen(b, 'r1', 'b1');
      await backspaceNoop(b, 'b1');
    });

    it('A-row-body-empty-first-line: in an open row page, an empty first body line goes; the caret moves to the next body line', async () => {
      const b = await boot([...database('db', rows), P('b1', '', 'r1'), P('b2', 'second', 'r1'), P('x', 'tail')]);

      await clickOpen(b, 'r1', 'b1');
      const out = await backspaceUndoable(b, 'b1');

      expect(out.tree).toContain('b2"second"@r1');
      expect(out.tree).not.toContain('b1"');
      expect(out.caret).toBe('b2|');
    });

    it('A-row-body-sole-empty-line: in an open row page, the sole empty body line never leaves the row', async () => {
      const b = await boot([...database('db', [{ id: 'r1', title: 'One', body: ['b1'] }]), P('b1', '', 'r1'), P('x', 'tail')]);

      await clickOpen(b, 'r1', 'b1');
      const before = await tree(b);

      await press(b.root, 'b1');

      expect(await tree(b)).toBe(before);
    });

    it('A-row-body-after-collapsed-toggle: in an open row page, a line after a collapsed toggle joins the toggle title', async () => {
      const b = await boot([
        ...database('db', [{ id: 'r1', title: 'One', body: ['t', 'b2'] }]), toggle('t', 'T', ['k'], false, 'r1'), P('k', 'kid', 't'), P('b2', 'second', 'r1'),
      ]);

      await clickOpen(b, 'r1', 'b2');
      const out = await backspaceUndoable(b, 'b2');

      expect(out.tree).toContain('t/toggle"Tsecond"@r1');
      expect(out.tree).toContain('k"kid"@t');
      expect(out.caret).toBe('t|T');
    });
  });

  describe('tabs with the second tab open', () => {
    const openSecond = async (b: Booted): Promise<void> => {
      const pill = Array.from(b.root.querySelectorAll<HTMLElement>('[role="tab"]')).find(element => element.textContent?.includes('Beta'));

      pill?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
      b.editor.module.yjsManager.stopCapturing();
    };

    it('A-after-tabs-second-open: a line after tabs joins the second tab\'s last line, never the hidden first tab', async () => {
      const b = await boot([...tabs('tb', ['a'], ['c']), P('a', 'alpha', 'tb1'), P('c', 'beta', 'tb2'), P('x', 'tail')]);

      await openSecond(b);
      expect(await tree(b)).toContain('a"alpha"@tb1(H)');
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('c"betatail"@tb2');
      expect(out.tree).toContain('a"alpha"@tb1(H)');
      expect(out.caret).toBe('c|beta');
    });

    it('A-first-in-second-tab: the first line of the open second tab stays in it, and never reaches into the first tab', async () => {
      const b = await boot([...tabs('tb', ['a'], ['c', 'd']), P('a', 'alpha', 'tb1'), P('c', 'beta', 'tb2'), P('d', 'more', 'tb2')]);

      await openSecond(b);
      await backspaceNoop(b, 'c');
    });

    it('A-empty-first-in-second-tab: an empty first line of the open second tab goes; the caret moves to its next line', async () => {
      const b = await boot([...tabs('tb', ['a'], ['c', 'd']), P('a', 'alpha', 'tb1'), P('c', '', 'tb2'), P('d', 'more', 'tb2')]);

      await openSecond(b);
      const out = await backspaceUndoable(b, 'c');

      expect(out.tree).toContain('a"alpha"@tb1(H)');
      expect(out.tree).not.toContain('c""');
      expect(out.caret).toBe('d|');
    });
  });

  describe('a line with children merged into each kind of target', () => {
    it('A-children-into-open-toggle-last-line: they stay visible and follow the joined line', async () => {
      const b = await boot([toggle('t', 'T', ['k'], true), P('k', 'kid', 't'), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(O) k"kidtail"@t m"milk"@k');
    });

    it('A-children-into-column-line: they stay visible and follow the joined line', async () => {
      const b = await boot([...columns('cl', ['a'], ['b']), P('a', 'left', 'cl1'), P('b', 'right', 'cl2'), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toContain('b"righttail"@cl2');
      expect(out.tree).toContain('m"milk"@b');
      expect(out.tree).not.toContain('(H)');
    });

    it('A-children-into-collapsed-heading: they stay outside, one level up, in the joined line\'s place', async () => {
      const b = await boot([heading('h', 'Head', ['k'], false), P('k', 'kid', 'h'), Pk('x', 'tail', ['m']), P('m', 'milk', 'x'), P('z', 'after')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Headtail"(C) k"kid"@h(H) m"milk" z"after"');
    });

    it('A-children-into-empty-collapsed-toggle: they stay outside, one level up', async () => {
      const b = await boot([toggle('t', 'T', [], false), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"Ttail"(C) m"milk"');
    });

    it('A-children-into-empty-open-toggle: they go inside the open toggle and show', async () => {
      const b = await boot([toggle('t', 'T', [], true), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"Ttail"(O) m"milk"@t');
    });

    it('A-children-into-callout-last-line: they stay visible and follow the joined line', async () => {
      const b = await boot([callout('co', ['k']), P('k', 'kid', 'co'), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" k"kidtail"@co m"milk"@k');
    });

    it('A-children-into-table: the table is selected and nothing moves', async () => {
      const b = await boot([...table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A1', 'tbl'), P('c2', 'B1', 'tbl'), P('c3', 'A2', 'tbl'), P('c4', 'B2', 'tbl'), Pk('x', 'tail', ['m']), P('m', 'milk', 'x')]);
      const before = await tree(b);

      await press(b.root, 'x');
      b.editor.module.yjsManager.stopCapturing();

      expect(await tree(b)).toBe(before.replace('tbl/table""', 'tbl/table""(S)'));
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('A-children-into-toggle-inside-collapsed-heading-line: a line with children after a collapsed heading in a callout keeps them in the callout', async () => {
      const b = await boot([callout('co', ['h', 'x']), heading('h', 'Head', ['k'], false, 'co'), P('k', 'kid', 'h'), Pk('x', 'tail', ['m'], 'co'), P('m', 'milk', 'x')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" h/header"Headtail"@co(C) k"kid"@h(H) m"milk"@co');
    });
  });

  describe('a text selection at the block start', () => {
    it('A-selection-after-collapsed-toggle: Backspace over selected text at the start does not join or move anything', async () => {
      const b = await boot([toggle('t', 'T', ['k'], false), P('k', 'kid', 't'), P('x', 'tail')]);
      const { event } = await backspaceNoop(b, 'x', { select: [0, 2] });

      expect(event.defaultPrevented).toBe(false);
    });

    it('A-selection-first-in-toggle: Backspace over selected text at the start of a toggle\'s first line keeps it in the toggle', async () => {
      const b = await boot([toggle('t', 'T', ['k'], true), P('k', 'kid', 't')]);
      const { event } = await backspaceNoop(b, 'k', { select: [0, 2] });

      expect(event.defaultPrevented).toBe(false);
    });

    it('A-selection-collapsed-toggle-title: Backspace over selected text at the start of a collapsed toggle title deletes text natively, no convert', async () => {
      const b = await boot([P('a', 'above'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't')]);
      const { event } = await backspaceNoop(b, 't', { select: [0, 2] });

      expect(event.defaultPrevented).toBe(false);
    });

    it('A-selection-nested-list: Backspace over selected text at the start of a nested list item does not outdent', async () => {
      const b = await boot([item('l1', 'one', 'unordered', undefined, ['l2']), item('l2', 'two', 'unordered', 'l1')]);
      const { event } = await backspaceNoop(b, 'l2', { select: [0, 2] });

      expect(event.defaultPrevented).toBe(false);
    });

    it('A-selection-heading-collapsed: Backspace over selected text at the start of a line after a collapsed heading does not join', async () => {
      const b = await boot([heading('h', 'Head', ['k'], false), P('k', 'kid', 'h'), P('x', 'tail')]);
      const { event } = await backspaceNoop(b, 'x', { select: [0, 4] });

      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('empty containers', () => {
    it('A-after-empty-open-toggle: a line after an open toggle with no children joins its title', async () => {
      const b = await boot([toggle('t', 'T', [], true), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"Ttail"(O)');
      expect(out.caret).toBe('t|T');
    });

    it('A-after-empty-collapsed-heading: a line after a collapsed heading with no children joins its title', async () => {
      const b = await boot([heading('h', 'Head', [], false), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('h/header"Headtail"(C)');
    });

    it('A-after-callout-with-empty-line: a line after a callout whose only line is empty fills that line', async () => {
      const b = await boot([callout('co', ['k']), P('k', '', 'co'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" k"tail"@co');
      expect(out.caret).toBe('k|');
    });

    it('A-empty-after-callout-with-empty-line: an empty line after a callout whose only line is empty goes; caret into the callout line', async () => {
      const b = await boot([callout('co', ['k']), P('k', '', 'co'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('co/callout"" k""@co');
      expect(out.caret).toBe('k|');
    });

    it('A-empty-after-empty-title-collapsed-toggle: an empty line after an empty collapsed toggle goes; the toggle and its hidden child stay', async () => {
      const b = await boot([toggle('t', '', ['k'], false), P('k', 'kid', 't'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle""(C) k"kid"@t(H)');
      expect(out.caret).toMatch(/^t\|/);
    });

    it('A-empty-after-empty-title-collapsed-toggle-empty-kid: an empty line after an empty collapsed toggle with an empty hidden child never deletes the toggle', async () => {
      const b = await boot([toggle('t', '', ['k'], false), P('k', '', 't'), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle""(C) k""@t(H)');
    });

    it('A-text-after-empty-title-collapsed-toggle: a line after an empty collapsed toggle fills its title; the child stays hidden', async () => {
      const b = await boot([toggle('t', '', ['k'], false), P('k', 'kid', 't'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"tail"(C) k"kid"@t(H)');
    });

    it('A-empty-after-empty-toggle-no-kids: an empty line after an empty toggle with no children removes the empty toggle (nothing is in it)', async () => {
      const b = await boot([toggle('t', '', [], false), P('x', '')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('x""');
      expect(out.caret).toBe('x|');
    });

    it('A-empty-with-kids-after-collapsed: an empty line with children after a collapsed toggle goes; its children stay outside, in its place', async () => {
      const b = await boot([toggle('t', 'T', ['k'], false), P('k', 'kid', 't'), Pk('x', '', ['m']), P('m', 'milk', 'x'), P('z', 'after')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(C) k"kid"@t(H) m"milk" z"after"');
      expect(out.caret).toMatch(/^t\|/);
    });

    it('A-after-open-toggle-with-empty-child: an empty child of an open toggle is the line above, and the root line fills it', async () => {
      const b = await boot([toggle('t', 'T', ['k'], true), P('k', '', 't'), P('x', 'tail')]);
      const out = await backspaceUndoable(b, 'x');

      expect(out.tree).toBe('t/toggle"T"(O) k"tail"@t');
    });
  });
});
