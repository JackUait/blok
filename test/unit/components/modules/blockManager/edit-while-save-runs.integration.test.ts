/** A write that comes from a save must not bring back what an edit changed while that save ran. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { Blok as Editor } from '../../../../../src/blok';
import { LONGEST_WAIT_MS, SavePlace } from '../../../../../src/components/modules/blockManager/save-order';
import type { BlockYjsSync } from '../../../../../src/components/modules/blockManager/yjs-sync';
import type { YjsManager } from '../../../../../src/components/modules/yjs';
import { GRID_ORDER_KEY, GRID_ROWS_KEY } from '../../../../../src/components/modules/yjs/serializer';
import { Paragraph, type ParagraphData } from '../../../../../src/tools/paragraph';
import type { Blok } from '../../../../../types';
import { reflectContentEditable } from '../../../helpers/reflect-content-editable';

const gate: { shut: boolean; waiting: Array<() => void>; saves: number; items?: Array<{ id: string }> } = { shut: false, waiting: [], saves: 0 };

/** Its save() reads the text at once and answers when the test lets it. */
class Slow extends Paragraph {
  public save(content: HTMLDivElement): ParagraphData {
    const data = { ...super.save(content), ...(gate.items === undefined ? {} : { items: gate.items }) };

    if (!gate.shut) {
      return data;
    }
    gate.saves++;

    // The core awaits what save() returns.
    return new Promise((resolve) => {
      gate.waiting.push(() => resolve(data));
    }) as unknown as ParagraphData;
  }
}

const task = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 0);
});
const letSavesEnd = async (): Promise<void> => {
  gate.shut = false;
  while (gate.waiting.length > 0) {
    gate.waiting.splice(0).forEach((end) => end());
    await task();
  }
  await task();
  await task();
};

const state: { editor: Blok | null } = { editor: null };
const open = async (readOnly: boolean, shut = false): Promise<{ editor: Blok; doc: YjsManager; texts: () => unknown[]; isDrawingChange: () => boolean }> => {
  const holder = document.body.appendChild(document.createElement('div'));

  gate.shut = shut;
  const created: unknown = new Editor({
    holder, readOnly, tools: { paragraph: Slow },
    data: { blocks: ['a', 'b', 'c'].map((id) => ({ id, type: 'paragraph', data: { text: `Text ${id}`, old: 1 } })) },
  });
  const editor = created as Blok;

  state.editor = editor;
  await editor.isReady;
  await task();
  const { yjsManager: doc, blockManager } = (editor as unknown as { module: { yjsManager: YjsManager; blockManager: { isSyncingFromYjs: boolean } } }).module;

  return { editor, doc, isDrawingChange: () => blockManager.isSyncingFromYjs, texts: () => doc.toJSON().map(({ data }) => data) };
};
const split = (editor: Blok): unknown => editor.blocks.splitBlock('b', { text: 'Far' }, 'paragraph', { text: 'Half' }, 2);
const OPENED = [{ text: 'Text a' }, { text: 'Text b' }, { text: 'Text c' }];
const SPLIT = [{ text: 'Text a' }, { text: 'Far' }, { text: 'Half' }, { text: 'Text c' }];

const restoreContentEditable = reflectContentEditable();

afterAll(restoreContentEditable);

describe('an edit while a save of its block runs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(gate, { shut: false, waiting: [], saves: 0, items: undefined });
    vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) => window.setTimeout(() => run({ didTimeout: false, timeRemaining: () => 50 }), 0));
  });

  afterEach(async () => {
    await letSavesEnd();
    await state.editor?.destroy();
    state.editor = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a split stays, and undo and redo take it whole, when the cleanup after the switch to editing was saving', async () => {
    const { editor, texts } = await open(true);

    gate.shut = true;
    void editor.readOnly.toggle(false);
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    split(editor);
    await letSavesEnd();
    expect(texts()).toEqual(SPLIT);

    editor.history.undo();
    await letSavesEnd();
    expect(texts()).toEqual(OPENED);

    editor.history.redo();
    await letSavesEnd();
    expect(texts()).toEqual(SPLIT);
  });

  it('a change of another person stays whole, when that cleanup was saving', async () => {
    const { editor, doc, texts } = await open(true);
    const peer = new Y.Doc();

    Y.applyUpdate(peer, doc.encodeStateAsUpdate());
    const known = Y.encodeStateVector(peer);

    gate.shut = true;
    void editor.readOnly.toggle(false);
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    peer.getMap<Y.Map<Y.Map<unknown>>>('blocks').get('b')?.get('data')?.set('text', 'From another');
    doc.applyRemoteUpdate(Y.encodeStateAsUpdate(peer, known), 'peer');
    await letSavesEnd();

    expect(texts()[1]).toMatchObject({ text: 'From another' });
  });

  it('a key the host writes meanwhile stays, also when the tool does not know it', async () => {
    const { editor, texts } = await open(true);

    gate.shut = true;
    void editor.readOnly.toggle(false);
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    const updated = editor.blocks.update('b', { note: 'From the host' });

    await letSavesEnd();
    await updated;
    await letSavesEnd();
    expect(texts()[1]).toEqual({ text: 'Text b', note: 'From the host' });

    editor.history.undo();
    await letSavesEnd();
    expect(texts()[1]).toEqual({ text: 'Text b' });
  });

  it('a key the host writes stays, when what the tool added to the change of another person was saving', async () => {
    const { doc, texts } = await open(false);
    const peer = new Y.Doc();

    Y.applyUpdate(peer, doc.encodeStateAsUpdate());
    const known = Y.encodeStateVector(peer);

    const field = document.querySelector('[data-blok-id="b"] [data-blok-tool="paragraph"]');
    // Like a tool that completes what another person wrote, while it is still being drawn.
    const completing = new MutationObserver(() => {
      completing.disconnect();
      field?.append(' and more');
    });

    completing.observe(field ?? document, { childList: true, characterData: true, subtree: true });
    gate.shut = true;
    peer.getMap<Y.Map<Y.Map<unknown>>>('blocks').get('b')?.get('data')?.set('text', 'Theirs');
    doc.applyRemoteUpdate(Y.encodeStateAsUpdate(peer, known), 'peer');
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    doc.updateBlockData('b', 'note', 'From the host');
    await letSavesEnd();

    expect(texts()[1]).toEqual({ text: 'Theirs and more', note: 'From the host' });
  });

  it('ends when the block changes during every save, and keeps the last change', async () => {
    const { editor, doc, texts } = await open(true);
    const edits = { count: 0 };

    gate.shut = true;
    void editor.readOnly.toggle(false);
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    const before = gate.saves;

    while (gate.waiting.length > 0 && edits.count < 50) {
      edits.count++;
      doc.updateBlockData('b', 'text', `Edit ${edits.count}`);
      gate.waiting.splice(0).forEach((end) => end());
      await task();
      await task();
    }

    expect(edits.count).toBeLessThanOrEqual(5);
    expect(gate.saves - before).toBeLessThanOrEqual(4);
    expect(texts()[1]).toMatchObject({ text: `Edit ${edits.count}` });
  });

  it('a split stays when the cleanup of a page opened for editing was saving', async () => {
    const { editor, texts } = await open(false, true);

    expect(gate.waiting.length).toBeGreaterThan(0);
    split(editor);
    await letSavesEnd();
    expect(texts()).toEqual(SPLIT);

    editor.history.undo();
    await letSavesEnd();
    expect(texts()).toEqual(OPENED);
  });

  it('a split stays when a change that a tool reported was saving', async () => {
    const { editor, texts } = await open(false);

    gate.shut = true;
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));
    split(editor);
    await letSavesEnd();
    expect(texts()).toEqual(SPLIT);

    editor.history.undo();
    await letSavesEnd();
    expect(texts()).toEqual(OPENED);
  });

  /** Opens a page whose block `b` holds one item, and starts a save of it. */
  const saveItems = async (): Promise<Awaited<ReturnType<typeof open>>> => {
    const opened = await open(false);

    gate.items = [{ id: 'first' }];
    opened.editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(opened.texts()[1]).toMatchObject({ items: [{ id: 'first' }] }));
    gate.shut = true;
    opened.editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0));

    return opened;
  };

  it('an item this editor wrote and replaced meanwhile does not come back', async () => {
    const { doc, texts } = await saveItems();

    doc.updateBlockData('b', 'items', [{ id: 'between' }]);
    gate.items = [{ id: 'last' }];
    await letSavesEnd();

    expect(texts()[1]).toMatchObject({ items: [{ id: 'last' }] });
  });

  it('an item another person adds meanwhile stays, also when this editor writes too', async () => {
    const { doc, texts, isDrawingChange } = await saveItems();
    const peer = new Y.Doc();

    Y.applyUpdate(peer, doc.encodeStateAsUpdate());
    const known = Y.encodeStateVector(peer);
    const items = peer.getMap<Y.Map<Y.Map<unknown>>>('blocks').get('b')?.get('data')?.get('items') as Y.Map<Y.Map<unknown>>;

    items.get(GRID_ROWS_KEY)?.set('theirs', new Y.Map([['id', 'theirs']]));
    (items.get(GRID_ORDER_KEY) as unknown as Y.Array<string>).push(['theirs']);
    doc.applyRemoteUpdate(Y.encodeStateAsUpdate(peer, known), 'peer');
    doc.updateBlockData('b', 'text', 'Mine');
    // While the change is still being drawn, no save is written at all.
    await vi.waitFor(() => expect(isDrawingChange()).toBe(false));
    await letSavesEnd();

    expect(texts()[1]).toMatchObject({ items: expect.arrayContaining([{ id: 'first' }, { id: 'theirs' }]) });
  });

  /** Opens a page for editing and waits until it is drawn: until then a reported change is held back. */
  const openAndSettle = async (): Promise<Awaited<ReturnType<typeof open>>> => {
    const opened = await open(false);

    await vi.waitFor(() => expect(opened.isDrawingChange()).toBe(false));
    await letSavesEnd();

    return opened;
  };

  /** Lets the held saves end one after another, the last one first. */
  const endLastFirst = async (): Promise<void> => {
    gate.shut = false;
    for (const end of gate.waiting.splice(0).reverse()) {
      end();
      await task();
    }
    await letSavesEnd();
  };

  for (const [order, endSaves] of [['in turn', letSavesEnd], ['the last one first', endLastFirst]] as const) {
    it(`a change the tool takes back while its saves run leaves no undo step (they end ${order})`, async () => {
      const { editor, texts } = await openAndSettle();
      const block = editor.blocks.getById('b');

      // A picked file: the tool shows it and reports it twice.
      gate.shut = true;
      gate.items = [{ id: 'picked' }];
      block?.dispatchChange();
      block?.dispatchChange();
      await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(2));
      // Its upload fails: the tool takes the file back.
      gate.items = undefined;
      block?.dispatchChange({ derived: true, from: ['items'] });
      block?.dispatchChange();
      await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(4));
      await endSaves();

      expect(texts()).toEqual(OPENED);
      expect(editor.history.canUndo()).toBe(false);
    });
  }

  it('a save that started first and ends last does not bring back what was taken away', async () => {
    const { editor, texts } = await openAndSettle();

    gate.shut = true;
    gate.items = [{ id: 'gone' }];
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
    gate.items = undefined;
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(2));
    await endLastFirst();

    expect(texts()).toEqual(OPENED);
  });

  const textOf = (id: string): Element => {
    const field = document.querySelector(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

    if (field === null) {
      throw new Error(`no text in ${id}`);
    }

    return field;
  };

  it('a save that never ends does not hold back the next edit, and writes nothing if it ends after all', async () => {
    const { editor, texts } = await openAndSettle();

    gate.shut = true;
    gate.items = [{ id: 'old' }];
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
    const stuck = gate.waiting.splice(0);

    gate.shut = false;
    gate.items = undefined;
    textOf('b').append(' typed');
    await vi.waitFor(() => expect(texts()[1]).toEqual({ text: 'Text b typed' }));

    editor.history.undo();
    await letSavesEnd();
    expect(texts()).toEqual(OPENED);
    editor.history.redo();
    await letSavesEnd();
    expect(texts()[1]).toEqual({ text: 'Text b typed' });

    stuck.forEach((end) => end());
    await letSavesEnd();
    expect(texts()[1]).toEqual({ text: 'Text b typed' });
  });

  it('only the first edit waits for a save that never ends', async () => {
    const { editor, texts } = await openAndSettle();

    gate.shut = true;
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
    gate.waiting.splice(0);
    gate.shut = false;
    textOf('b').append(' typed');
    await vi.waitFor(() => expect(texts()[1]).toEqual({ text: 'Text b typed' }));
    const wait = vi.spyOn(SavePlace.prototype, 'waitForTurn');

    textOf('b').append(' more');
    await vi.waitFor(() => expect(texts()[1]).toEqual({ text: 'Text b typed more' }));
    expect(wait).toHaveBeenCalled();
    expect(wait.mock.results.filter(({ value }) => value !== undefined)).toEqual([]);
  });

  it('a save that ends very late writes nothing, also when the newer one had nothing to write', async () => {
    const { editor, texts } = await openAndSettle();

    gate.shut = true;
    gate.items = [{ id: 'old' }];
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
    const stuck = gate.waiting.splice(0);

    gate.shut = false;
    gate.items = undefined;
    editor.blocks.getById('b')?.dispatchChange();
    await new Promise((resolve) => {
      setTimeout(resolve, 3 * LONGEST_WAIT_MS);
    });
    stuck.forEach((end) => end());
    await letSavesEnd();

    expect(texts()).toEqual(OPENED);
    expect(editor.history.canUndo()).toBe(false);
  });

  it('a save that fails does not hold back the next edit', async () => {
    const { editor, texts } = await openAndSettle();
    const fails: Array<() => void> = [];

    vi.spyOn(Slow.prototype, 'save').mockImplementationOnce(() => new Promise((_resolve, reject) => {
      fails.push(() => reject(new Error('no save')));
    }) as unknown as ParagraphData);
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(fails).toHaveLength(1));
    textOf('b').append(' typed');
    await task();
    fails.forEach((fail) => fail());
    await vi.waitFor(() => expect(texts()[1]).toEqual({ text: 'Text b typed' }));

    editor.history.undo();
    await letSavesEnd();
    expect(texts()).toEqual(OPENED);
  });

  it('a letter typed while derived data saves again stays its own undo step', async () => {
    const { editor, doc, texts } = await openAndSettle();

    gate.items = [{ id: 'picked' }];
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(texts()[1]).toMatchObject({ items: [{ id: 'picked' }] }));
    gate.shut = true;
    gate.items = [{ id: 'uploaded' }];
    editor.blocks.getById('b')?.dispatchChange({ derived: true, from: ['items'] });
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
    // Makes that save old.
    doc.updateBlockData('b', 'note', 'From the host');
    doc.beginGesture('discrete');
    const held = gate.waiting.length;

    textOf('b').append(' typed');
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(held));
    await letSavesEnd();
    expect(texts()[1]).toMatchObject({ text: 'Text b typed', items: [{ id: 'uploaded' }] });

    editor.history.undo();
    await letSavesEnd();
    expect(texts()[1]).toMatchObject({ text: 'Text b', items: [{ id: 'uploaded' }] });
  });

  it('typing in a block whose save answers at once waits for nothing', async () => {
    const { texts } = await openAndSettle();

    const wait = vi.spyOn(SavePlace.prototype, 'waitForTurn');
    const timers = vi.spyOn(globalThis, 'setTimeout');

    for (const letter of 'twenty letters typed') {
      textOf('b').append(letter);
      await task();
    }
    await vi.waitFor(() => expect(texts()[1]).toEqual({ text: 'Text btwenty letters typed' }));

    expect(wait.mock.calls.length).toBeGreaterThanOrEqual(20);
    expect(wait.mock.results.filter(({ value }) => value !== undefined)).toEqual([]);
    expect(timers.mock.calls.filter(([, delay]) => delay === LONGEST_WAIT_MS)).toEqual([]);
  });

  for (const [kind, change] of [['a change', undefined], ['derived data', { derived: true, from: ['text'] }]] as const) {
    it(`a save of ${kind} does not write what a block held before it was replaced`, async () => {
      const { editor, doc, texts } = await openAndSettle();

      gate.shut = true;
      editor.blocks.getById('b')?.dispatchChange(change);
      await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
      const first = gate.waiting.splice(0);
      // Tunes make a new block object with the same id.
      const updated = editor.blocks.update('b', { text: 'New' }, {});

      await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThanOrEqual(1));
      gate.shut = false;
      gate.waiting.splice(0).forEach((end) => end());
      await updated;
      expect(texts()[1]).toEqual({ text: 'New' });
      // A later save can put it right again, so every state counts.
      const seen: unknown[] = [];

      doc.onDocUpdate(() => seen.push(texts()[1]));
      first.forEach((end) => end());
      await letSavesEnd();

      expect([...seen, texts()[1]].filter((data) => (data as ParagraphData).text !== 'New')).toEqual([]);
    });
  }

  it('stops watching the block when its save fails', async () => {
    const { editor } = await open(false);
    const { yjsSync } = (editor as unknown as { module: { blockManager: { yjsSync: BlockYjsSync } } }).module.blockManager;
    const watch = yjsSync.watchChanges.bind(yjsSync);
    const ends: Array<ReturnType<typeof vi.fn>> = [];

    vi.spyOn(yjsSync, 'watchChanges').mockImplementation((id) => {
      const end = vi.fn(watch(id));

      ends.push(end);

      return end;
    });
    // An error that cannot become text gets past the core's own catch.
    vi.spyOn(Slow.prototype, 'save').mockImplementation(() => Promise.reject(Object.create(null)) as unknown as ParagraphData);
    editor.blocks.getById('b')?.dispatchChange();
    await vi.waitFor(() => expect(ends.length).toBeGreaterThan(0));
    await task();

    ends.forEach((end) => expect(end).toHaveBeenCalled());
  });

  it('a split stays right after an insert', async () => {
    const { editor, doc } = await open(false);

    gate.shut = true;
    editor.blocks.insert('paragraph', { text: 'New text' }, {}, 1, false, false, 'n');
    editor.blocks.splitBlock('n', { text: 'New' }, 'paragraph', { text: 'text' }, 2);
    await letSavesEnd();

    expect(doc.toJSON().map(({ data }) => data)).toEqual([{ text: 'Text a' }, { text: 'New' }, { text: 'text' }, { text: 'Text b' }, { text: 'Text c' }]);
  });
});
