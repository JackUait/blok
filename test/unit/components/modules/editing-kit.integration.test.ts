/** Editing code is downloaded for editing only, and editing turns on only once it is in. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Blok, BlokConfig } from '../../../../types';
import { encode } from '../../../../src/components/modules/collaboration/sync-wire';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';

const KIT = '../../../../src/components/modules/editing/kit';

const kit: { loads: number; gate: Promise<void> | null; failures: number } = { loads: 0, gate: null, failures: 0 };
const editors: Blok[] = [];

const mockKit = async (importOriginal: () => Promise<unknown>): Promise<unknown> => {
  kit.loads += 1;
  await kit.gate;
  if (kit.failures > 0) {
    kit.failures -= 1;
    throw new Error('offline');
  }

  return importOriginal();
};

const holdKit = (): (() => void) => {
  const held = { open: (): void => undefined };

  kit.gate = new Promise<void>((resolve) => {
    held.open = resolve;
  });

  return () => held.open();
};

const settle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 20);
});

/** A fresh module graph per test, so each one loads the kit anew. */
const open = async (readOnly: boolean, ids = ['p1'], config: Partial<BlokConfig> = {}): Promise<Blok> => {
  vi.resetModules();
  // Per test: a vi.mock factory result outlives resetModules.
  vi.doMock(KIT, mockKit);
  const { Blok: Editor } = await import('../../../../src/blok');
  const { Paragraph } = await import('../../../../src/tools/paragraph');
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor: unknown = new Editor({
    holder,
    readOnly,
    tools: { paragraph: Paragraph },
    data: { blocks: ids.map((id) => ({ id, type: 'paragraph', data: { text: 'Text' } })) },
    tabSync: false,
    ...config,
  });
  const blok = editor as Blok;

  editors.push(blok);
  await blok.isReady;

  return blok;
};

// jsdom keeps contentEditable as a plain property; a browser reflects it to the attribute core queries.
const reflected = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');

const editable = (): string | undefined => document.querySelector<HTMLElement>('[data-blok-id="p1"] [data-blok-tool="paragraph"]')?.contentEditable;

// A cold transform of the whole editor can outlast one test's timeout.
beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
    configurable: true,
    get(this: HTMLElement): string {
      return this.getAttribute('contenteditable') ?? 'inherit';
    },
    set(this: HTMLElement, value: string) {
      this.setAttribute('contenteditable', String(value));
    },
  });
  await import('../../../../src/blok');
  await import(KIT);
}, 60_000);

afterAll(() => {
  if (reflected === undefined) {
    Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
  } else {
    Object.defineProperty(HTMLElement.prototype, 'contentEditable', reflected);
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(kit, { loads: 0, gate: null, failures: 0 });
});

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
  document.body.replaceChildren();
  vi.doUnmock(KIT);
  vi.restoreAllMocks();
});

describe('the editing kit', () => {
  it('is not downloaded by a page that is only read', async () => {
    const editor = await open(true);

    await settle();
    expect(kit.loads).toBe(0);
    expect(editor.readOnly.isEnabled).toBe(true);
    expect(document.body.textContent).toContain('Text');
  });

  it.each([['onChange'], ['onSave']])('is downloaded while idle by a page that is read, when its host listens for edits (%s)', async (name) => {
    const editor = await open(true, ['p1'], { [name]: () => undefined });

    await vi.waitFor(() => expect(kit.loads).toBe(1));
    expect(editor.readOnly.isEnabled).toBe(true);

    await settle();
    void editor.readOnly.toggle(false);
    expect(editor.readOnly.isEnabled).toBe(false);
  });

  it('stays out of a page whose only onSave is the one its adapter wires', async () => {
    const onSave = Object.assign(() => undefined, { [Symbol.for('blok.adapter-save')]: true });

    await open(true, ['p1'], { onSave });
    await settle();

    expect(kit.loads).toBe(0);
  });

  it('is in before an editable page is ready', async () => {
    const editor = await open(false);

    expect(kit.loads).toBe(1);
    expect(editor.readOnly.isEnabled).toBe(false);
    expect(editable()).toBe('true');
  });

  it('keeps the page readable until it arrives, then turns editing on', async () => {
    const editor = await open(true);
    const release = holdKit();
    const switched = editor.readOnly.toggle(false);

    await settle();
    expect(editor.readOnly.isEnabled).toBe(true);
    expect(editable()).not.toBe('true');

    release();
    await expect(switched).resolves.toBe(false);
    expect(editable()).toBe('true');
  });

  it('turns editing on in the same task once it is in', async () => {
    const editor = await open(false);

    await editor.readOnly.toggle(true);
    void editor.readOnly.toggle(false);

    expect(editor.readOnly.isEnabled).toBe(false);
  });

  it('the last call wins while it downloads', async () => {
    const editor = await open(true);
    const release = holdKit();
    const switched = editor.readOnly.toggle(false);

    await editor.readOnly.toggle(true);
    release();

    await expect(switched).resolves.toBe(true);
    expect(editable()).not.toBe('true');
  });

  it('two bare toggles while it downloads cancel each other', async () => {
    const editor = await open(true);
    const release = holdKit();
    const both = [editor.readOnly.toggle(), editor.readOnly.toggle()];

    release();
    await Promise.all(both);

    expect(editor.readOnly.isEnabled).toBe(true);
  });

  it('stays readable when the download fails, and the next switch tries again', async () => {
    const editor = await open(true);

    kit.failures = 1;
    await expect(editor.readOnly.toggle(false)).resolves.toBe(true);
    expect(document.body.textContent).toContain('Text');

    await expect(editor.readOnly.toggle(false)).resolves.toBe(false);
    expect(editable()).toBe('true');
  });

  it('an editable page whose download failed opens to read, and edits once the network is back', async () => {
    // Boot asks twice: once early, once before the switch.
    kit.failures = 2;
    const editor = await open(false);

    expect(editor.readOnly.isEnabled).toBe(true);
    expect(document.body.textContent).toContain('Text');

    window.dispatchEvent(new Event('online'));
    await settle();
    expect(editor.readOnly.isEnabled).toBe(false);
  });

  it('an editor destroyed during the download stays gone', async () => {
    const editor = await open(true);
    const release = holdKit();
    const switched = editor.readOnly.toggle(false);

    await editor.destroy();
    editors.length = 0;
    release();

    await expect(switched).resolves.toBe(true);
  });

  it('Shift+Down on a selected block takes the next one while the page is only read, and Backspace does nothing', async () => {
    const editor = await open(true, ['p1', 'p2', 'p3']);
    const press = (key: string, shiftKey = false): void => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, shiftKey, bubbles: true, cancelable: true }));
    };
    const selected = (): Array<string | null> =>
      Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((node) => node.getAttribute('data-blok-id'));

    (editor as unknown as { module: { blockSelection: { selectBlockByIndex: (index: number) => void } } }).module.blockSelection.selectBlockByIndex(0);
    press('ArrowDown', true);
    expect(selected()).toEqual(['p1', 'p2']);

    press('Backspace');
    expect(editor.blocks.getBlocksCount()).toBe(3);
    expect(kit.loads).toBe(0);
  });

  describe('a caret set by code while it downloads', () => {
    const textOf = (id: string): Node | null => document.querySelector(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`)?.firstChild ?? null;
    const setCaret = (id: string): void => window.getSelection()?.collapse(textOf(id), 2);
    const caret = (): unknown[] => {
      const { anchorNode = null, anchorOffset = null, rangeCount = 0 } = window.getSelection() ?? {};

      return [rangeCount, anchorNode === textOf('p1'), anchorOffset];
    };

    it('is still there once a page that was read can be edited', async () => {
      const editor = await open(true);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);

      setCaret('p1');
      release();
      await switched;
      await settle();

      expect(editor.readOnly.isEnabled).toBe(false);
      expect(caret()).toEqual([1, true, 2]);
    });

    it('is still there in a room', async () => {
      const release = holdKit();
      const sockets: Array<{ readyState: number; protocol: string; onopen?: (event: unknown) => void; onmessage?: (event: { data: unknown }) => void }> = [];
      const socketFactory = (): unknown => {
        const socket = { readyState: 0, protocol: '', send: vi.fn(), close: vi.fn() };

        sockets.push(socket);

        return socket;
      };
      const opened = open(false, [], { server: 'https://sync.test/api/', collaboration: { doc: 'room', socketFactory } as unknown as BlokConfig['collaboration'] });
      const state = { isOpen: false };

      void opened.then(() => {
        state.isOpen = true;
      });
      await vi.waitFor(() => expect(kit.loads > 0 || state.isOpen).toBe(true), { timeout: 5000 });
      await settle();
      // A room that waits for the code gives code no chance to set a caret before it.
      if (!state.isOpen) {
        release();
      }
      const editor = await opened;
      const socket = sockets.at(-1);
      const peer = new DocumentStore(new YBlockSerializer());

      peer.fromJSON([{ id: 'p1', type: 'paragraph', data: { text: 'Text' } }]);
      Object.assign(socket ?? {}, { readyState: 1, protocol: 'blok-sync.v1' });
      socket?.onopen?.({});
      socket?.onmessage?.({ data: encode({ type: 'control', tag: { format: 2, epoch: 0, lineage: '0123456789abcdef0123456789abcdef' } }) });
      socket?.onmessage?.({ data: encode({ type: 'syncStep2', update: peer.encodeStateAsUpdate() }) });
      await vi.waitFor(() => expect(textOf('p1')).not.toBeNull());
      setCaret('p1');
      release();
      await vi.waitFor(() => expect(editor.readOnly.isEnabled).toBe(false));
      await settle();

      expect(caret()).toEqual([1, true, 2]);
      peer.destroy();
    });
  });

  describe('a key pressed while it downloads', () => {
    /** Puts the caret in the block's text, as a click there does. */
    const click = (id: string): void => {
      const text = document.querySelector(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

      text?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      window.getSelection()?.setBaseAndExtent(text?.firstChild ?? document.body, 2, text?.firstChild ?? document.body, 2);
    };
    const press = (key: string, target: Element = document.body): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

      target.dispatchEvent(event);

      return event;
    };
    const texts = (): Array<string | null> => Array.from(document.querySelectorAll('[data-blok-tool="paragraph"]')).map((node) => node.textContent);

    it('works on the text once it is in', async () => {
      const editor = await open(true);
      const release = holdKit();
      // Two calls wait, one key press.
      const switched = [editor.readOnly.toggle(false), editor.readOnly.toggle(false)];

      click('p1');
      expect(press('Enter').defaultPrevented).toBe(true);
      expect(texts()).toEqual(['Text']);
      release();
      await Promise.all(switched);

      await vi.waitFor(() => expect(texts()).toEqual(['Te', 'xt']));
    });

    it('is left alone without a click in the text, in a field, and after the host went back to reading', async () => {
      const editor = await open(true);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);
      const field = document.body.appendChild(document.createElement('input'));

      expect(press('Enter').defaultPrevented).toBe(false);
      click('p1');
      expect(press('Enter', field).defaultPrevented).toBe(false);
      await editor.readOnly.toggle(true);
      expect(press('Enter').defaultPrevented).toBe(false);
      release();
      await switched;

      expect(texts()).toEqual(['Text']);
    });

    it('is forgotten with the editor', async () => {
      const editor = await open(true);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);

      click('p1');
      await editor.destroy();
      editors.length = 0;
      expect(press('Enter').defaultPrevented).toBe(false);
      release();
      await switched;
    });
  });

  describe('a file dragged over the page while it downloads', () => {
    const send = (type: string, target: Element, relatedTarget: Element | null = null): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
      const dataTransfer = { types: ['Files'], files: [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }], dropEffect: 'none', getData: () => '', setData: () => undefined };

      Object.defineProperties(event, { dataTransfer: { value: dataTransfer }, clientX: { value: 5 }, clientY: { value: 5 }, relatedTarget: { value: relatedTarget } });
      target.dispatchEvent(event);

      return event;
    };
    const row = (id: string): HTMLElement => {
      const found = document.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

      if (found === null) {
        throw new Error(`no block ${id}`);
      }

      return found;
    };
    const marked = (): number => document.querySelectorAll('[data-drop-indicator]').length;

    it('does not open the file in place of the page, and its drop is done once the code is in', async () => {
      const editor = await open(true, ['p1', 'p2']);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);
      const drops: Element[] = [];

      expect(send('dragover', row('p2')).defaultPrevented).toBe(true);
      document.addEventListener('drop', (event) => drops.push(event.target as Element), { once: true });
      expect(send('drop', row('p2')).defaultPrevented).toBe(true);
      expect(drops).toEqual([]);
      release();
      await switched;

      await vi.waitFor(() => expect(drops).toEqual([row('p2')]));
      expect(marked()).toBe(0);
    });

    it('shows its line as soon as the code is in, with the pointer held still', async () => {
      const editor = await open(true, ['p1', 'p2']);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);

      send('dragover', row('p2'));
      expect(marked()).toBe(0);
      release();
      await switched;

      await vi.waitFor(() => expect(row('p2').hasAttribute('data-drop-indicator')).toBe(true));
    });

    it('is forgotten when it leaves the page, and is not ours outside the editor', async () => {
      const editor = await open(true, ['p1', 'p2']);
      const release = holdKit();
      const switched = editor.readOnly.toggle(false);

      send('dragover', row('p2'));
      send('dragleave', row('p2'));
      expect(send('drop', document.body).defaultPrevented).toBe(false);
      release();
      await switched;
      await settle();

      expect(marked()).toBe(0);
    });
  });
});
