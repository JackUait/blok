import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { dateMentionHtml } from '../../../../src/shared/date-mention';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { OutputData } from '../../../../types';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

describe('live date mentions', () => {
  const state: { editor?: Runtime; holder?: HTMLDivElement } = {};

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0));
    state.holder = document.createElement('div');
    document.body.appendChild(state.holder);
  });

  afterEach(() => {
    state.editor?.destroy();
    state.holder?.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const open = async (text: string): Promise<Runtime> => {
    const editor = new Blok({
      holder: state.holder,
      tools: { paragraph: Paragraph },
      data: { blocks: [{ id: 'p', type: 'paragraph', data: { text } }] },
    }) as unknown as Runtime;

    state.editor = editor;
    await editor.isReady;
    await settle();

    return editor;
  };

  const chips = (): HTMLElement[] => Array.from(state.holder?.querySelectorAll<HTMLElement>('time[data-blok-date]') ?? []);

  it('shows Today and saves the date, not the label', async () => {
    const editor = await open(`Due ${dateMentionHtml('2026-12-12')} and ${dateMentionHtml('2026-12-25')}`);
    const [today, later] = chips();

    expect(today.textContent).toBe('Today');
    expect(later.textContent).toBe('December 25, 2026');
    expect(today.getAttribute('contenteditable')).toBe('false');
    expect(today.hasAttribute('data-blok-mutation-free')).toBe(true);

    const saved = await editor.save();

    expect(saved.blocks[0].data.text).toEqual([
      { text: 'Due ' },
      { embed: { html: dateMentionHtml('2026-12-12') } },
      { text: ' and ' },
      { embed: { html: dateMentionHtml('2026-12-25') } },
    ]);
  });

  it('paints a chip added after load', async () => {
    await open('x');
    const paragraph = state.holder?.querySelector('[data-blok-element-content] > *');

    expect(paragraph).not.toBeNull();
    paragraph?.insertAdjacentHTML('beforeend', dateMentionHtml('2026-12-13'));
    await settle();

    expect(chips()[0].textContent).toBe('Tomorrow');
  });
});
