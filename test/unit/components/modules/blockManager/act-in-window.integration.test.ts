/** In the frame after a change from the document, a person's edit is their undo step and a peer's rewrite is not. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { Blok as Editor } from '../../../../../src/blok';
import type { YjsManager } from '../../../../../src/components/modules/yjs';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { Blok } from '../../../../../types';

const frames = new Set<() => void>();
const state: { editor: Blok | null } = { editor: null };
const task = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 0);
});
const tasks = async (count = 5): Promise<void> => {
  for (const _ of Array.from({ length: count })) {
    await task();
  }
};
const frame = async (): Promise<void> => {
  const due = [...frames];

  frames.clear();
  due.forEach((run) => run());
  await tasks();
};
const field = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

  if (found === null) {
    throw new Error(`no field in ${id}`);
  }

  return found;
};

const open = async (): Promise<{ editor: Blok; doc: YjsManager; peerWrites: (id: string, text: string) => void }> => {
  const holder = document.body.appendChild(document.createElement('div'));
  const created: unknown = new Editor({
    holder, tools: { paragraph: Paragraph },
    data: { blocks: ['a', 'b', 'c'].map((id) => ({ id, type: 'paragraph', data: { text: `Text ${id}` } })) },
  });
  const editor = created as Blok;

  state.editor = editor;
  await editor.isReady;
  await tasks();
  await frame();
  await frame();
  const { yjsManager: doc } = (editor as unknown as { module: { yjsManager: YjsManager } }).module;
  const peer = new Y.Doc();
  const peerWrites = (id: string, text: string): void => {
    Y.applyUpdate(peer, doc.encodeStateAsUpdate());
    const known = Y.encodeStateVector(peer);

    peer.getMap<Y.Map<Y.Map<unknown>>>('blocks').get(id)?.get('data')?.set('text', text);
    doc.applyRemoteUpdate(Y.encodeStateAsUpdate(peer, known), 'peer');
  };

  return { editor, doc, peerWrites };
};
const textOf = (doc: YjsManager, id: string): unknown => doc.toJSON().find((block) => block.id === id)?.data.text;

/** An edit with no beforeinput: an event, then a change of the DOM. */
const editIn = (id: string): void => {
  field(id).dispatchEvent(new Event('input', { bubbles: true }));
  field(id).append(' edited');
};

describe('an edit of a person inside the window of a peer\'s change', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frames.clear();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      frames.add(() => run(performance.now()));

      return frames.size;
    });
  });

  afterEach(async () => {
    await state.editor?.destroy();
    state.editor = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const settle = async (): Promise<void> => {
    await tasks();
    await frame();
    await frame();
  };

  it.each([['before', true], ['after', false]])('undo takes back the edit and leaves the peer\'s block, when the peer wrote %s it', async (_when, peerFirst) => {
    const { editor, doc, peerWrites } = await open();

    if (peerFirst) {
      peerWrites('b', 'From the peer');
      await tasks();
      editIn('a');
    } else {
      peerWrites('c', 'Opens the window');
      await tasks();
      editIn('a');
      peerWrites('b', 'From the peer');
    }
    await tasks();
    // A tool finishes the peer's rewrite late.
    field('b').append('!');
    await settle();

    expect(textOf(doc, 'a')).toBe('Text a edited');
    expect(textOf(doc, 'b')).toBe('From the peer!');

    editor.history.undo();
    await settle();
    expect(textOf(doc, 'a')).toBe('Text a');
    expect(textOf(doc, 'b')).toBe('From the peer!');
    expect(editor.history.canUndo()).toBe(false);

    editor.history.redo();
    await settle();
    expect(textOf(doc, 'a')).toBe('Text a edited');
    expect(textOf(doc, 'b')).toBe('From the peer!');
  });

  it('an edit in the block the peer just changed is a step of its own', async () => {
    const { editor, doc, peerWrites } = await open();

    peerWrites('b', 'From the peer');
    await tasks();
    editIn('b');
    await settle();
    expect(textOf(doc, 'b')).toBe('From the peer edited');

    editor.history.undo();
    await settle();
    expect(textOf(doc, 'b')).toBe('From the peer');
  });

  it('a paste that waited, and starts its step with no event, is a step of its own', async () => {
    const { editor, doc, peerWrites } = await open();

    peerWrites('b', 'From the peer');
    await tasks();
    window.getSelection()?.collapse(field('b'), 1);
    doc.beginGesture('discrete');
    field('b').append(' edited');
    await settle();
    expect(textOf(doc, 'b')).toBe('From the peer edited');

    editor.history.undo();
    await settle();
    expect(textOf(doc, 'b')).toBe('From the peer');
  });
});
