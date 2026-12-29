import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../src/components/core';
import type * as PlatformModule from '../../../src/components/modules/tabSync/platform';
import { Paragraph } from '../../../src/tools';
import type { BlokConfig, OutputBlockData, OutputData } from '../../../types';

/**
 * Blocks are drawn and editable before the editor is ready. The idle callbacks
 * are held here, so each test acts in that time.
 */

// jsdom has no navigator.locks, so the browser platform would never open a session.
vi.mock('../../../src/components/modules/tabSync/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof PlatformModule>();
  const { createFakePlatform } = await import('./modules/tabSync/fakes');

  return { ...actual, browserTabPlatform: createFakePlatform() };
});

const cores: Core[] = [];
const held: Array<() => void> = [];
/** Past the write buffer and the onChange window. */
const SETTLE_MS = 1000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const paragraph = (id: string, text = id): OutputBlockData => ({ id, type: 'paragraph', data: { text } });

const create = (extra: Partial<BlokConfig>): Core => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({ holder, logLevel: 'ERROR', tools: { paragraph: Paragraph }, ...extra } as BlokConfig);

  cores.push(core);

  return core;
};

const inputOf = (core: Core, id: string): HTMLElement => {
  const element = core.moduleInstances.UI.nodes.redactor.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (element === null) {
    throw new Error(`no input in ${id}`);
  }

  return element;
};

const drawn = (core: Core, id: string): Promise<void> => vi.waitFor(() => {
  inputOf(core, id);
});

/** Lets held work run until `done` settles. */
const release = async (done: Promise<unknown>): Promise<void> => {
  const state = { over: false };

  void done.finally(() => {
    state.over = true;
  });
  await vi.waitFor(() => {
    held.splice(0).forEach((run) => run());
    expect(state.over).toBe(true);
  }, { timeout: 5000, interval: 5 });
};

/** Types as a browser does: beforeinput, the change, input. */
const type = (core: Core, id: string, text: string): void => {
  const element = inputOf(core, id);

  element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
  element.textContent = text;
  element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
};

const inDocument = (core: Core, id: string): string => JSON.stringify(core.moduleInstances.YjsManager.getBlockDataObject(id));

const savedIn = (onSave: ReturnType<typeof vi.fn>): string => JSON.stringify((onSave.mock.lastCall?.[0] as OutputData | undefined)?.blocks);

describe('an edit made before the editor is ready', () => {
  // jsdom does not write the property to the attribute, and Blok finds inputs by the attribute.
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('contenteditable') ?? 'inherit';
      },
      set(this: HTMLElement, value: string) {
        this.setAttribute('contenteditable', value);
      },
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    held.length = 0;
    vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) =>
      held.push(() => callback({ didTimeout: false, timeRemaining: () => 50 })));
  });

  afterEach(() => {
    cores.splice(0).forEach((core) => {
      Object.values(core.moduleInstances).forEach((module) => {
        if (typeof (module as { destroy?: unknown }).destroy === 'function') {
          (module as { destroy: () => void }).destroy();
        }
      });
    });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('reaches the document, onChange and onSave, and the host hears it only once ready', async () => {
    const onChange = vi.fn();
    const onSave = vi.fn();
    const core = create({ data: { blocks: [paragraph('a'), paragraph('b')] }, onChange, onSave });

    await drawn(core, 'a');
    type(core, 'a', 'typed');
    await wait(SETTLE_MS);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();

    await release(core.isReady);
    await wait(SETTLE_MS);

    expect(inDocument(core, 'a')).toContain('typed');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(savedIn(onSave)).toContain('typed');
  });

  it('reaches onChange when the host has no onSave', async () => {
    const onChange = vi.fn();
    const core = create({ data: { blocks: [paragraph('a')] }, onChange });

    await drawn(core, 'a');
    type(core, 'a', 'typed');
    await release(core.isReady);
    await wait(SETTLE_MS);

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['blocks.render()', (core: Core): Promise<unknown> => core.moduleInstances.API.methods.blocks.render({ blocks: [paragraph('n')] }), 'n'],
    ['a language change', (core: Core): Promise<unknown> => core.moduleInstances.I18n.update({ locale: 'de' }), 'a'],
  ])('is kept while the page is drawn again by %s', async (_name, redraw, id) => {
    const onChange = vi.fn();
    const onSave = vi.fn();
    const core = create({ data: { blocks: [paragraph('a')] }, onChange, onSave });

    await release(core.isReady);
    const before = inputOf(core, 'a');
    const done = Promise.resolve(redraw(core));

    await vi.waitFor(() => expect(inputOf(core, id)).not.toBe(before));
    type(core, id, 'typed');
    await release(done);
    await wait(SETTLE_MS);

    expect(inDocument(core, id)).toContain('typed');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(savedIn(onSave)).toContain('typed');
  });

  it('keeps a second tab on its own text, as an edit after ready does while it joins', async () => {
    const first = create({ documentId: 'gap-doc', data: { blocks: [paragraph('a', 'one')] } });

    await release(first.isReady);
    await vi.waitFor(() => expect(first.moduleInstances.TabSync.role).toBe('leader'));

    const onSave = vi.fn();
    const second = create({ documentId: 'gap-doc', data: { blocks: [paragraph('a', 'one')] }, onSave });

    await drawn(second, 'a');
    type(second, 'a', 'one two');
    // The write lands before tab sync starts to listen.
    await wait(SETTLE_MS);
    await release(second.isReady);
    await wait(SETTLE_MS);

    expect(second.moduleInstances.TabSync.role).toBe('solo');
    expect(inputOf(second, 'a').textContent).toBe('one two');
    expect(inDocument(second, 'a')).toContain('one two');
    expect(savedIn(onSave)).toContain('one two');
    expect(inDocument(first, 'a')).toContain('one');
  });

  it('watches no block until one is touched, then only that one', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const core = create({ data: { blocks: Array.from({ length: 50 }, (_, i) => paragraph(`p${i}`)) } });

    await drawn(core, 'p49');
    const watched = (): Array<string | null | undefined> => observe.mock.calls
      .map(([node]) => (node as Element).getAttribute?.('data-blok-id'))
      .filter((id) => id !== null && id !== undefined);

    expect(watched()).toEqual([]);
    type(core, 'p7', 'x');
    type(core, 'p7', 'xy');
    expect(watched()).toEqual(['p7']);
    await release(core.isReady);
  });

  it('leaves the document alone when a block nobody touched redraws itself', async () => {
    const onChange = vi.fn();
    const core = create({ data: { blocks: [paragraph('a'), paragraph('b')] }, onChange });

    await drawn(core, 'b');
    type(core, 'a', 'typed');
    inputOf(core, 'b').textContent = 'redrawn';
    await release(core.isReady);
    await wait(SETTLE_MS);

    expect(inDocument(core, 'b')).not.toContain('redrawn');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
