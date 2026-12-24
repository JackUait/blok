import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Paragraph } from '../../src/tools/paragraph';
import type { API, BlokConfig, EditorWidth } from '../../types';

interface Setters {
  width: { get(): EditorWidth; set(mode: EditorWidth): void; toggle(): void };
  placeholder: { get(): string | false; set(value: string | false): void };
}

const editors: Blok[] = [];

const boot = (config: Partial<BlokConfig> = {}): { holder: HTMLElement; editor: Blok; setters: Setters } => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({ holder, tools: { paragraph: Paragraph }, ...config });

  editors.push(editor);

  return { holder, editor, setters: editor as unknown as Setters };
};

const waitTicks = async (ticks: number): Promise<void> => {
  for (const _ of Array.from({ length: ticks })) {
    await Promise.resolve();
  }
};

describe('setters called while the editor boots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([0, 1, 2, 3, 5])('width.set() %i microtasks after construction takes effect', async (ticks) => {
    const { holder, editor, setters } = boot();

    if (ticks > 0) {
      await waitTicks(ticks);
    }
    setters.width.set('full');
    expect(setters.width.get()).toBe('full');
    await editor.isReady;

    expect(setters.width.get()).toBe('full');
    expect(holder.querySelector('[data-blok-width="full"]')).not.toBeNull();
  });

  it('width.toggle() during boot starts from the buffered mode', async () => {
    const { editor, setters } = boot();

    setters.width.set('full');
    await waitTicks(1);
    setters.width.toggle();
    await editor.isReady;

    expect(setters.width.get()).toBe('narrow');
  });

  it.each([0, 1, 2, 3, 5])('placeholder.set() %i microtasks after construction takes effect', async (ticks) => {
    const { editor, setters } = boot({ placeholder: 'from config' });

    if (ticks > 0) {
      await waitTicks(ticks);
    }
    setters.placeholder.set('from set');
    await editor.isReady;

    expect(setters.placeholder.get()).toBe('from set');
    const { blocks } = editor as unknown as Pick<API, 'blocks'>;

    expect(blocks.getBlockByIndex(0)?.holder.innerHTML).toContain('from set');
  });
});
