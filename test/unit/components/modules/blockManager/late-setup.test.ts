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

const holdIdle = (): void => {
  held.length = 0;
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) =>
    held.push(() => callback({ didTimeout: false, timeRemaining: () => 50 })));
};

const paragraphs = (count: number, prefix = 'p'): OutputData['blocks'] => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}${i}`,
  type: 'paragraph',
  data: { text: '' },
}));

describe('late block setup', () => {
  const mounted: { editor?: TestEditor; holder?: HTMLElement } = {};

  const input = (id: string): HTMLElement => {
    const element = mounted.holder?.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

    if (!element) {
      throw new Error(`no input in ${id}`);
    }

    return element;
  };

  const mount = (count: number): TestEditor => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor = new Blok({
      holder,
      tools: { paragraph: Paragraph },
      data: { blocks: paragraphs(count) },
    }) as unknown as TestEditor;

    Object.assign(mounted, { editor, holder });

    return editor;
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

  it('asks the browser once for many blocks', async () => {
    const editor = mount(1);

    await editor.isReady;
    holdIdle();
    editor.blocks.insertMany(paragraphs(200, 'new'));

    expect(held).toHaveLength(1);
    runHeld();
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
