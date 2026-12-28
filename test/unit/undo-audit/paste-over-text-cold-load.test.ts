import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PasteCode from '../../../src/components/modules/paste/paste-code';
import type * as LazyStyles from '../../../src/components/utils/lazy-styles';
import type * as Logger from '../../../src/components/utils/logger';
import type { OutputBlockData } from '../../../types';

/**
 * A paste over text selected across blocks replaces it. The paste code loads
 * on the first paste, so the text must stay until that code is in: a host
 * would save the page without it, and a room would send the delete.
 */

interface Gate { opened: Promise<void>; open: () => void; fail: () => void; isLoaded: boolean }

const code = vi.hoisted(() => {
  const gate = (): Gate => {
    const parts: Partial<Gate> = {};
    const opened = new Promise<void>((resolve, reject) => {
      parts.open = resolve;
      parts.fail = (): void => reject(new Error('chunk failed'));
    });

    opened.catch(() => undefined);

    return { opened, open: parts.open ?? ((): void => undefined), fail: parts.fail ?? ((): void => undefined), isLoaded: false };
  };

  return { gate, engine: gate(), markdown: gate(), loads: 0 };
});

vi.mock('../../../src/components/modules/paste/paste-code', async (importOriginal) => {
  const actual = await importOriginal<typeof PasteCode>();

  return {
    importEngine: () => {
      code.loads++;

      return code.engine.opened.then(() => actual.importEngine());
    },
    importMarkdown: async () => {
      const { markdown } = code;

      code.loads++;
      await markdown.opened;
      const converter = await actual.importMarkdown();

      markdown.isLoaded = true;

      return converter;
    },
    isMarkdownLoaded: () => code.markdown.isLoaded,
  };
});

// No idle warm-up: these tests need the first paste to wait for the load.
vi.mock('../../../src/components/utils/lazy-styles', async (importOriginal) => ({
  ...await importOriginal<typeof LazyStyles>(),
  whenIdle: (): void => undefined,
}));

vi.mock('../../../src/components/utils/logger', async (importOriginal) => ({
  ...await importOriginal<typeof Logger>(),
  log: vi.fn(),
}));

import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { BLOK_MIME_TYPE } from '../../../src/components/modules/paste/constants';
import { loadPasteEngine } from '../helpers/paste-engine';
import { Page, Paragraph } from '../../../src/tools';
import { ALL_TOOLS, bootExact, holderOf, P, settle, sleep, snapshot, type Booted } from './helpers/exactness';

interface Internals {
  blockManager: { setCurrentBlockByChildNode: (node: Node) => void };
  readOnly: { toggle: (state: boolean) => Promise<boolean> };
  yjsManager: {
    applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
    encodeStateAsUpdate: (vector?: Uint8Array) => Uint8Array;
    getStateVector: () => Uint8Array;
  };
}

const internals = (b: Booted): Internals => b.editor.module as unknown as Internals;

const todo = (checked: boolean): OutputBlockData => ({ id: 'b', type: 'list', data: { text: 'beta two', style: 'checklist', checked } });
const PAGE = [P('a', 'alpha one'), P('b', 'beta two'), P('z', 'zeta end'), P('q', 'last line')];
const WORD = { 'text/plain': 'new' };
const MARKDOWN = { 'text/plain': '# Title\n\n- one\n- two' };
const HTML = { 'text/html': '<p>First</p><ul><li>one</li><li>two</li></ul><p>Last</p>', 'text/plain': 'First\n\n- one\n- two\n\nLast' };

class PlainTool extends Paragraph {}

Object.defineProperty(PlainTool, 'pasteConfig', { value: false });

/** What the host answers about a pasted page link. */
const host: { answer: Promise<{ title: string }> } = { answer: Promise.resolve({ title: 'Plan' }) };

const page = {
  class: Page,
  config: { pageIdFromHref: (href: string) => /pg-(\w+)/.exec(href)?.[1], resolve: () => host.answer },
};

const booted: Booted[] = [];
const onChange = vi.fn();
const onSave = vi.fn();

const boot = async (blocks: OutputBlockData[] = PAGE): Promise<Booted> => {
  const b = await bootExact(blocks, { tools: { ...ALL_TOOLS, plain: PlainTool, page }, onChange, onSave });

  booted.push(b);
  await settle();
  onChange.mockClear();
  onSave.mockClear();

  return b;
};

const fieldOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const field = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(el => el.closest('[data-blok-id]') === holder);

  if (field === undefined) {
    throw new Error(`no text in ${id}`);
  }

  return field;
};

const textNode = (b: Booted, id: string): Node => fieldOf(b, id).firstChild ?? fieldOf(b, id);

const select = (b: Booted, from: [string, number], to: [string, number] = from): void => {
  const range = document.createRange();

  fieldOf(b, from[0]).focus();
  range.setStart(textNode(b, from[0]), from[1]);
  range.setEnd(textNode(b, to[0]), to[1]);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  internals(b).blockManager.setCurrentBlockByChildNode(textNode(b, from[0]));
};

const selectText = (b: Booted): void => select(b, ['a', 2], ['z', 2]);

const selectBlocks = async (b: Booted, ids: string[]): Promise<void> => {
  const { blockSelection } = b.editor.module as unknown as {
    blockSelection: { selectBlock: (block: unknown) => void; adoptSelectionIntoNavigationMode: () => boolean };
  };

  ids.forEach(id => blockSelection.selectBlock(b.editor.module.blockManager.getBlockById(id)));
  blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

const press = (key: string, init: KeyboardEventInit = {}): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
};

const paste = (data: Record<string, string>): Event => {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (format: string): string => data[format] ?? '', setData: () => undefined, types: Object.keys(data), files: [] },
  });

  (document.activeElement ?? document.body).dispatchEvent(event);

  return event;
};

/** What the browser does for a letter no handler took. */
const type = (b: Booted, id: string, offset: number, text: string): void => {
  const field = fieldOf(b, id);
  const old = field.textContent ?? '';

  field.textContent = `${old.slice(0, offset)}${text}${old.slice(offset)}`;
  select(b, [id, offset + text.length]);
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
};

const textsOf = (b: Booted): unknown[] => b.editor.module.yjsManager.toJSON().map(({ data }) => data.text);

const pageOf = (b: Booted): unknown[] => Array.from(b.root.querySelectorAll('[data-blok-id]')).map(holder => holder.textContent);

/** The code comes in, and the paste lands. */
const load = async (): Promise<void> => {
  code.engine.open();
  code.markdown.open();
  await vi.dynamicImportSettled();
  await settle();
  await settle();
};

/** The same actions with the code already in. */
const whenLoaded = async (act: (b: Booted) => void | Promise<void>, blocks?: OutputBlockData[]): Promise<unknown> => {
  const [engine, markdown] = [code.engine, code.markdown];

  code.engine = code.gate();
  code.markdown = code.gate();
  await load();
  const b = await boot(blocks);

  select(b, ['q', 0]);
  paste({ 'text/plain': '# warm' });
  await settle();
  b.editor.history.undo();
  await settle();
  selectText(b);
  await act(b);
  await settle();
  await settle();
  const { model } = await snapshot(b.editor, b.root);

  Object.assign(code, { engine, markdown });

  return withoutIds(model.blocks);
};

const withoutIds = (blocks: unknown[]): unknown => (blocks as OutputBlockData[]).map(({ type: tool, data }) => ({ tool, data }));

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  // At 0,0, where jsdom puts every range, the inline toolbar measures with a span it adds to the block: a change.
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 50, 20));
  await loadPasteEngine();
  code.engine = code.gate();
  code.markdown = code.gate();
  code.loads = 0;
  host.answer = Promise.resolve({ title: 'Plan' });
});

afterEach(async () => {
  for (const b of booted.splice(0)) {
    await b.destroy();
  }
  vi.restoreAllMocks();
});

describe('a paste over text selected across blocks, before the paste code is in', () => {
  describe.each([['a word', WORD], ['Markdown', MARKDOWN], ['HTML', HTML]])('%s', (_name, data) => {
    it('keeps the text on the page and in the document, and tells the host nothing', async () => {
      const b = await boot();
      const before = await snapshot(b.editor, b.root);

      selectText(b);
      expect(paste(data).defaultPrevented).toBe(true);
      await sleep(600);

      const now = await snapshot(b.editor, b.root);

      expect(now.model).toEqual(before.model);
      expect(now.dom).toEqual(before.dom);
      expect(onChange).not.toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('then replaces the text as with the code in, and one undo takes both back', async () => {
      const wanted = await whenLoaded(() => void paste(data));
      const b = await boot();
      const before = await snapshot(b.editor, b.root);

      selectText(b);
      paste(data);
      await settle();
      await load();
      const after = await snapshot(b.editor, b.root);

      expect(withoutIds(after.model.blocks)).toEqual(wanted);

      b.editor.history.undo();
      expect((await snapshot(b.editor, b.root)).model).toEqual(before.model);
      expect(b.editor.history.canUndo()).toBe(false);
      b.editor.history.redo();
      expect((await snapshot(b.editor, b.root)).model).toEqual(after.model);
    });
  });

  it('waits for the Markdown converter too', async () => {
    const b = await boot();

    code.engine.open();
    select(b, ['q', 0]);
    paste(WORD);
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'newlast line']);
    selectText(b);
    paste(MARKDOWN);
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'newlast line']);
    await load();
    expect(textsOf(b)).not.toContain('beta two');
    expect(textsOf(b)).toContain('Title');
  });

  it('pastes HTML when only the Markdown converter fails to load', async () => {
    const b = await boot();

    selectText(b);
    paste(HTML);
    code.markdown.fail();
    code.engine.open();
    await vi.dynamicImportSettled();
    await settle();
    await settle();
    expect(textsOf(b)).toContain('alFirst');
    expect(textsOf(b)).not.toContain('beta two');
  });

  it('asks for the Markdown converter once: a slow second try must not hold a page without the text', async () => {
    const b = await boot();
    const { markdown } = code;

    selectText(b);
    paste(MARKDOWN);
    code.engine.open();
    await vi.dynamicImportSettled();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);

    code.markdown = code.gate();
    markdown.fail();
    await settle();
    await settle();

    expect(pageOf(b).join('\n')).toContain('# Title');
  });

  it('keeps the old text when the code fails to load, and puts the plain text at the start of the selection', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    code.engine.fail();
    await settle();
    await settle();
    expect(textsOf(b)).toEqual(['alnewpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('pastes without formatting when Shift was down at the paste and is up when the code comes in', async () => {
    const b = await boot();

    selectText(b);
    press('v', { shiftKey: true, metaKey: true });
    paste({ 'text/html': '<h1>Big</h1>', 'text/plain': 'plain' });
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
    await load();
    expect(textsOf(b)).toEqual(['alplainta end', 'last line']);
  });
});

describe('during the wait', () => {
  it('a letter over the selection replaces it, and the paste lands before the letter', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    press('x');
    await settle();
    expect(textsOf(b)).toEqual(['alxta end', 'last line']);
    await load();
    expect(textsOf(b)).toEqual(['alnewxta end', 'last line']);

    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alxta end', 'last line']);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('a click and a letter in another block stay, and the paste replaces the text it was made over', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    select(b, ['q', 4]);
    press('x');
    type(b, 'q', 4, 'x');
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alnewta end', 'lastx line']);

    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'lastx line']);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('a letter typed inside the selected text keeps that text', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    select(b, ['b', 4]);
    press('x');
    type(b, 'b', 4, 'x');
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alnewpha one', 'betax two', 'zeta end', 'last line']);
  });

  it('a paste made in a tool that takes no pastes lands there as text when the selected text changed', async () => {
    const b = await boot([{ id: 'c', type: 'plain', data: { text: 'let a' } }, P('b', 'beta two'), P('q', 'last line')]);

    select(b, ['c', 3], ['b', 4]);
    paste(WORD);
    select(b, ['b', 2]);
    press('x');
    type(b, 'b', 2, 'x');
    await settle();
    await load();
    expect([fieldOf(b, 'c').textContent, fieldOf(b, 'b').textContent]).toEqual(['letnew a', 'bexta two']);
  });

  it.each([['a word', WORD, { 'text/plain': 'two' }], ['Markdown', MARKDOWN, { 'text/plain': '# Second' }]])('a second paste of %s lands after the first', async (_name, first, second) => {
    const wanted = await whenLoaded(async () => {
      paste(first);
      await settle();
      paste(second);
    });
    const b = await boot();

    selectText(b);
    paste(first);
    paste(second);
    await settle();
    await load();
    expect(withoutIds((await snapshot(b.editor, b.root)).model.blocks)).toEqual(wanted);
  });

  it('a second paste in another block lands there', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    select(b, ['q', 4]);
    paste({ 'text/plain': ' two' });
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alnewta end', 'last two line']);
  });

  it('an undo takes back the step before the paste, and the paste still lands', async () => {
    const b = await boot();

    select(b, ['q', 0]);
    press('x');
    type(b, 'q', 0, 'x');
    await settle();
    selectText(b);
    paste(WORD);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
    await load();
    expect(textsOf(b)).toEqual(['alnewta end', 'last line']);
  });

  it('an undo that takes the selected blocks away loses no other text', async () => {
    const b = await boot();

    select(b, ['z', 8]);
    press('Enter');
    await settle();
    const made = b.editor.module.blockManager.currentBlock?.id ?? '';

    type(b, made, 0, 'made');
    await settle();
    select(b, [made, 1], ['q', 2]);
    paste(WORD);
    b.editor.history.undo();
    b.editor.history.undo();
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'newlast line']);
  });

  it('a block drag that is still on when the code comes in keeps the text', async () => {
    const b = await boot();
    const { dragManager } = b.editor.module as unknown as { dragManager: { isDragging: boolean } };

    selectText(b);
    paste(WORD);
    vi.spyOn(dragManager, 'isDragging', 'get').mockReturnValue(true);
    await load();
    expect(textsOf(b)).toEqual(['alnewpha one', 'beta two', 'zeta end', 'last line']);
  });

  const peerOf = (b: Booted): { store: DocumentStore; send: () => void } => {
    const yjs = internals(b).yjsManager;
    const store = new DocumentStore(new YBlockSerializer());

    store.applyRemoteUpdate(yjs.encodeStateAsUpdate());

    return { store, send: () => yjs.applyRemoteUpdate(store.encodeStateAsUpdate(yjs.getStateVector()), 'peer') };
  };

  it.each<[string, (store: DocumentStore) => void, unknown[]]>([
    ['types in the selected text', (store): void => void store.updateBlockData('b', 'text', 'beta two and more'), ['alnewpha one', 'beta two and more', 'zeta end', 'last line']],
    ['adds a block in it', (store): void => void store.addBlock(P('n', 'peer line'), 2), ['alnewpha one', 'beta two', 'peer line', 'zeta end', 'last line']],
    ['types after the selection', (store): void => void store.updateBlockData('q', 'text', 'last line, edited'), ['alnewta end', 'last line, edited']],
    ['removes a selected block', (store): void => store.removeBlock('b'), ['alnewpha one', 'zeta end', 'last line']],
    ['removes the first selected block', (store): void => store.removeBlock('a'), ['newbeta two', 'zeta end', 'last line']],
  ])('another person %s', async (_name, edit, wanted) => {
    const b = await boot();
    const peer = peerOf(b);

    selectText(b);
    paste(WORD);
    edit(peer.store);
    peer.send();
    await settle();
    await load();
    expect(textsOf(b)).toEqual(wanted);
    expect(pageOf(b)).toHaveLength(wanted.length);
  });

  it('another person ticks a selected to-do: it stays', async () => {
    const b = await boot([P('a', 'alpha one'), todo(false), P('z', 'zeta end'), P('q', 'last line')]);
    const peer = peerOf(b);

    selectText(b);
    paste(WORD);
    peer.store.updateBlockData('b', 'checked', true);
    peer.send();
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alnewpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('read-only keeps the text and drops the paste', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    await internals(b).readOnly.toggle(true);
    await load();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('read-only that ends before the code is in lets the paste land in its place', async () => {
    const b = await boot();

    selectText(b);
    paste(WORD);
    await internals(b).readOnly.toggle(true);
    await internals(b).readOnly.toggle(false);
    await load();
    expect(textsOf(b)).toEqual(['alnewta end', 'last line']);
  });

  it('an editor destroyed meanwhile ends quietly and deletes nothing', async () => {
    const b = await boot();
    const failures: unknown[] = [];
    const note = (reason: unknown): void => {
      failures.push(reason);
    };

    process.on('unhandledRejection', note);
    selectText(b);
    paste(WORD);
    await settle();
    const { yjsManager } = b.editor.module;
    const before = yjsManager.toJSON();

    booted.splice(0);
    await b.destroy();
    await load();
    process.off('unhandledRejection', note);
    expect(failures).toEqual([]);
    expect(before).toHaveLength(4);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('a paste over selected blocks, before the paste code is in', () => {
  it('words typed meanwhile are a step of their own', async () => {
    const b = await boot();

    await selectBlocks(b, ['a', 'b']);
    paste(WORD);
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
    select(b, ['q', 4]);
    press('x');
    type(b, 'q', 4, 'x');
    await load();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'new', 'zeta end', 'lastx line']);

    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'lastx line']);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('two pastes land one after the other', async () => {
    const b = await boot();

    await selectBlocks(b, ['a', 'b']);
    paste({ 'text/plain': 'first' });
    paste({ 'text/plain': 'second' });
    await load();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'first', 'second', 'zeta end', 'last line']);
  });

  it('a failed load still pastes the plain text', async () => {
    const b = await boot();

    await selectBlocks(b, ['a', 'b']);
    paste(WORD);
    code.engine.fail();
    await settle();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'new', 'zeta end', 'last line']);
  });

  it('lands after the selected block that is left when another person removes the last one', async () => {
    const b = await boot();
    const yjs = internals(b).yjsManager;
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
    await selectBlocks(b, ['a', 'b']);
    paste(WORD);
    peer.removeBlock('b');
    yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
    await settle();
    await load();
    expect(textsOf(b)).toEqual(['alpha one', 'new', 'zeta end', 'last line']);
  });
});

describe('a load that failed is not tried again by the same paste', () => {
  const makeCaret = (b: Booted): void => select(b, ['a', 5]);
  const cases: Array<[string, (b: Booted) => void | Promise<void>]> = [
    ['at the caret', makeCaret],
    ['over text', selectText],
    ['over blocks', (b): Promise<void> => selectBlocks(b, ['a', 'b'])],
  ];

  it.each(cases)('the paste code, %s', async (_name, place) => {
    const b = await boot();

    await place(b);
    paste(WORD);
    const { engine } = code;

    code.engine = code.gate();
    engine.fail();
    await settle();
    await settle();
    expect(code.loads).toBe(1);
    expect(pageOf(b).join('\n')).toContain('new');

    code.engine.open();
    code.markdown.open();
    select(b, ['q', 0]);
    paste(MARKDOWN);
    await vi.dynamicImportSettled();
    await settle();
    await settle();
    expect(textsOf(b)).toContain('Title');
  });

  it.each(cases)('the Markdown converter, %s', async (_name, place) => {
    const b = await boot();

    code.engine.open();
    await place(b);
    paste(MARKDOWN);
    await vi.dynamicImportSettled();
    await settle();
    const { markdown } = code;

    code.markdown = code.gate();
    markdown.fail();
    await settle();
    await settle();
    expect(code.loads).toBe(2);
    expect(pageOf(b).join('\n')).toContain('# Title');
  });
});

describe('a paste of a page link while the host is slow to answer', () => {
  const MENTION = '<a data-blok-page-id="1">Plan</a>';
  const kinds: Array<[string, Record<string, string>]> = [
    ['HTML', { 'text/html': '<p>See <a href="https://x.test/pg-1">Plan</a></p><p>end</p>', 'text/plain': 'See Plan\nend' }],
    ['HTML with a mention', { 'text/html': `<p>See ${MENTION}</p><p>end</p>`, 'text/plain': 'See Plan\nend' }],
    ['Markdown', { 'text/plain': '# Top\n\nSee [Plan](https://x.test/pg-1)' }],
    ['blocks', { [BLOK_MIME_TYPE]: JSON.stringify([{ id: 'c1', tool: 'paragraph', data: { text: `See ${MENTION}` } }, { id: 'c2', tool: 'paragraph', data: { text: 'end' } }]), 'text/plain': 'See Plan' }],
  ];
  const places: Array<[string, (b: Booted) => void | Promise<void>]> = [
    ['the caret', (b): void => select(b, ['a', 5])],
    ['selected text', selectText],
    ['selected blocks', (b): Promise<void> => selectBlocks(b, ['a', 'b'])],
  ];
  const all = kinds.flatMap(([kind, data]) => places.map(([where, place]) => ({ kind, data, where, place })));

  /** A host that answers when told to. */
  const slowHost = (): { give: () => Promise<void> } => {
    const parts: { give?: () => void } = {};

    host.answer = new Promise((resolve) => {
      parts.give = (): void => resolve({ title: 'Plan' });
    });

    return {
      give: async (): Promise<void> => {
        parts.give?.();
        await settle();
        await settle();
      },
    };
  };

  const ready = async (): Promise<Booted> => {
    code.engine.open();
    code.markdown.open();
    const b = await boot();

    select(b, ['q', 0]);
    paste({ 'text/plain': '# warm' });
    await vi.dynamicImportSettled();
    await settle();
    b.editor.history.undo();
    await settle();

    return b;
  };

  const fast = async (place: (b: Booted) => void | Promise<void>, data: Record<string, string>): Promise<unknown[]> => {
    host.answer = Promise.resolve({ title: 'Plan' });
    const b = await ready();

    await place(b);
    paste(data);
    await settle();
    await settle();

    return textsOf(b);
  };

  it.each(all)('$kind over $where: lands there, apart from the words typed meanwhile', async ({ data, place }) => {
    const wanted = await fast(place, data);

    expect(wanted.join()).toContain('data-blok-page-id');
    const answer = slowHost();
    const b = await ready();

    await place(b);
    paste(data);
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);

    select(b, ['q', 4]);
    press('x');
    type(b, 'q', 4, 'x');
    await settle();
    await answer.give();
    expect(textsOf(b)).toEqual([...wanted.slice(0, -1), 'lastx line']);

    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'lastx line']);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it.each(all)('$kind over $where: read-only drops it and keeps the text', async ({ data, place }) => {
    const answer = slowHost();
    const b = await ready();

    await place(b);
    paste(data);
    await settle();
    await internals(b).readOnly.toggle(true);
    await answer.give();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'last line']);
  });

  it('goes to the caret when another person removes its block', async () => {
    const [, data] = kinds[0];
    const answer = slowHost();
    const b = await ready();
    const yjs = internals(b).yjsManager;
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
    select(b, ['a', 5]);
    paste(data);
    select(b, ['q', 9]);
    peer.removeBlock('a');
    yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
    await settle();
    await answer.give();
    expect(textsOf(b).slice(0, 2)).toEqual(['beta two', 'zeta end']);
    expect(String(textsOf(b)[2])).toMatch(/^last lineSee /);
  });

  it('ends quietly when the editor goes', async () => {
    const [, data] = kinds[0];
    const answer = slowHost();
    const b = await ready();

    selectText(b);
    paste(data);
    await settle();
    const before = b.editor.module.yjsManager.toJSON();

    booted.splice(0);
    onChange.mockClear();
    await b.destroy();
    await answer.give();
    expect(before).toHaveLength(4);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a later paste that asks nothing does not wait', async () => {
    const answer = slowHost();
    const b = await ready();

    select(b, ['a', 5]);
    paste(kinds[0][1]);
    select(b, ['q', 0]);
    paste(WORD);
    await settle();
    expect(textsOf(b).at(-1)).toBe('newlast line');
    await answer.give();
    expect(String(textsOf(b)[0])).toMatch(/^alphaSee /);
  });

  it('two at one caret land in the order they were made', async () => {
    const wanted = await fast((b) => {
      select(b, ['a', 5]);
      paste(kinds[0][1]);
    }, { 'text/html': '<p><a href="https://x.test/pg-2">Plan</a> two</p>', 'text/plain': 'Plan two' });
    const answer = slowHost();
    const b = await ready();

    select(b, ['a', 5]);
    paste(kinds[0][1]);
    paste({ 'text/html': '<p><a href="https://x.test/pg-2">Plan</a> two</p>', 'text/plain': 'Plan two' });
    await settle();
    await answer.give();
    await answer.give();
    expect(textsOf(b)).toEqual(wanted);
  });
});
