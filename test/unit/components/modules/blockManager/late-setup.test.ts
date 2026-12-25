import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import Blok from '../../../../../src/blok';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputData } from '../../../../../types';

/**
 * Blocks get their input and key listeners after they are drawn. These tests
 * hold the idle callbacks and act before that work ran.
 */

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  caret: API['caret'];
  readOnly: API['readOnly'];
  module: { blockEvents: { keydown: (event: KeyboardEvent) => void } };
}

const held: Array<() => void> = [];

const runHeld = (): void => {
  held.splice(0).forEach((callback) => callback());
};

const holdIdle = (left = 50): void => {
  held.length = 0;
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) =>
    held.push(() => callback({ didTimeout: false, timeRemaining: () => left })));
};

const paragraphs = (count: number, prefix = 'p'): OutputData['blocks'] => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}${i}`,
  type: 'paragraph',
  data: { text: '' },
}));

describe('late block setup', () => {
  const mounted: { editor?: TestEditor; holder?: HTMLElement } = {};
  const others: Array<{ editor: TestEditor; holder: HTMLElement }> = [];

  const input = (id: string): HTMLElement => {
    const element = mounted.holder?.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

    if (!element) {
      throw new Error(`no input in ${id}`);
    }

    return element;
  };

  const build = (count: number, prefix?: string): { editor: TestEditor; holder: HTMLElement } => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor = new Blok({
      holder,
      tools: { paragraph: Paragraph },
      data: { blocks: paragraphs(count, prefix) },
    }) as unknown as TestEditor;

    return { editor, holder };
  };

  const mount = (count: number): TestEditor => {
    Object.assign(mounted, build(count));

    if (!mounted.editor) {
      throw new Error('no editor');
    }

    return mounted.editor;
  };

  /** How many blocks each task set up. A microtask ends the count of a task. */
  const countPerTask = (): number[] => {
    const tasks: number[] = [];
    const task = { open: false };
    const original = EventTarget.prototype.addEventListener;

    vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, ...args: Parameters<typeof original>) {
      original.apply(this, args);
      if (args[0] !== 'focus' || !(this instanceof HTMLElement) || this.getAttribute('contenteditable') !== 'true') {
        return;
      }
      if (!task.open) {
        task.open = true;
        tasks.push(0);
        queueMicrotask(() => {
          task.open = false;
        });
      }
      tasks[tasks.length - 1] += 1;
    });

    return tasks;
  };

  const pressEnter = (id: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true });

    input(id).dispatchEvent(event);

    return event;
  };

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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    mounted.editor?.destroy();
    mounted.holder?.remove();
    others.splice(0).forEach(({ editor, holder }) => {
      editor.destroy();
      holder.remove();
    });
  });

  it('is done for every block when isReady resolves, even if idle time ran out before', async () => {
    const clock = { now: 0 };

    // Each look at the clock costs more than one part may take.
    vi.spyOn(performance, 'now').mockImplementation(() => (clock.now += 10));

    const editor = mount(30);

    await editor.isReady;

    expect(input('p29').getAttribute('data-blok-empty')).toBe('true');
    expect(mounted.holder?.querySelector('[data-blok-testid="toolbar"]')).not.toBeNull();
    expect(pressEnter('p29').defaultPrevented).toBe(true);
  });

  it('lets the page have a turn between blocks while a document loads', async () => {
    const clock = { now: 0 };
    const perTask = countPerTask();

    vi.spyOn(performance, 'now').mockImplementation(() => (clock.now += 10));
    const editor = mount(30);

    await editor.isReady;

    // Two listeners a block: the input's own and the block's.
    expect(perTask.reduce((sum, count) => sum + count, 0)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...perTask)).toBeLessThanOrEqual(2);
  });

  it('does not finish the work of another editor when one gets ready', async () => {
    const big = mount(1);

    await big.isReady;
    holdIdle(0);
    big.blocks.insertMany(paragraphs(300, 'big'));

    const small = build(1, 'small');

    others.push(small);
    const ready = vi.fn();

    void small.editor.isReady.then(ready);
    await vi.waitFor(() => {
      if (small.holder.querySelector('[data-blok-id="small0"]') !== null) {
        runHeld();
      }
      expect(ready).toHaveBeenCalled();
    }, { timeout: 20000 });

    expect(small.holder.querySelector('[data-blok-id="small0"] [contenteditable="true"]')?.getAttribute('data-blok-empty')).toBe('true');
    expect(input('big299').hasAttribute('data-blok-empty')).toBe(false);
  });

  it('asks the browser once for many blocks', async () => {
    const editor = mount(1);

    await editor.isReady;
    holdIdle();
    editor.blocks.insertMany(paragraphs(200, 'new'));

    expect(held).toHaveLength(1);
    while (held.length > 0) {
      expect(held).toHaveLength(1);
      runHeld();
    }
    expect(input('new199').getAttribute('data-blok-empty')).toBe('true');
  });

  it('handles a key pressed in a block before its turn, once', async () => {
    const editor = mount(1);

    await editor.isReady;
    holdIdle();
    editor.blocks.insertMany(paragraphs(3, 'new'));
    const keydown = vi.spyOn(editor.module.blockEvents, 'keydown').mockImplementation(() => undefined);

    pressEnter('new2');
    expect(keydown).toHaveBeenCalledTimes(1);

    runHeld();
    pressEnter('new2');
    expect(keydown).toHaveBeenCalledTimes(2);
  });

  it('does not listen for keys again after the editor turned read-only', async () => {
    const editor = mount(1);

    await editor.isReady;
    holdIdle();
    editor.blocks.insertMany(paragraphs(3, 'new'));
    const target = input('new2');

    await editor.readOnly.toggle(true);
    const keydown = vi.spyOn(editor.module.blockEvents, 'keydown').mockImplementation(() => undefined);

    runHeld();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(keydown).not.toHaveBeenCalled();
    expect(target.getAttribute('data-blok-empty')).toBe('true');
  });

  it('drops the work of a destroyed editor', async () => {
    const editor = mount(1);

    await editor.isReady;
    holdIdle();
    editor.blocks.insertMany(paragraphs(3, 'new'));
    const target = input('new2');

    editor.destroy();
    mounted.editor = undefined;
    const listen = vi.spyOn(target, 'addEventListener');

    runHeld();
    expect(listen).not.toHaveBeenCalled();
  });
});
