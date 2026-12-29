import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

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

  const open = async (text: string, config: { dates?: boolean } = {}): Promise<Runtime> => {
    const editor = new Blok({
      ...config,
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

  it('keeps painting and saving a date that is there, with dates off', async () => {
    const html = dateMentionHtml('2026-12-13');
    const editor = await open(`Due ${html}`, { dates: false });

    expect(chips()).toHaveLength(1);
    expect(chips()[0]?.textContent).toBe('Tomorrow');
    expect((await editor.save()).blocks[0].data.text).toEqual([{ text: 'Due ' }, { embed: { html } }]);
  });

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

  it('does not search the whole page after a change when a chip is there', async () => {
    await open(`Due ${dateMentionHtml('2026-12-12')}`);
    const wrapper = state.holder?.querySelector('[data-blok-editor]');
    const scans = vi.spyOn(Element.prototype, 'querySelectorAll');

    chips()[0].parentElement?.append(document.createElement('br'));
    await settle();
    const chipScans = scans.mock.calls.filter(([selector], call) => scans.mock.contexts[call] === wrapper && selector.includes('data-blok-date'));

    expect(wrapper).not.toBeNull();
    expect(chipScans).toEqual([]);
  });

  describe('hover card', () => {
    const card = (): HTMLElement | null => document.querySelector('[data-blok-testid="date-mention-card"]');
    const hover = (chip: HTMLElement): void => {
      chip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    };

    const openWithTimers = async (): Promise<HTMLElement> => {
      await open(`Due ${dateMentionHtml('2026-12-12')}`);
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 11, 12, 10, 0) });

      return chips()[0];
    };

    it('shows the full date with a calendar after a hover, as Notion does', async () => {
      const chip = await openWithTimers();

      hover(chip);
      vi.advanceTimersByTime(300);
      expect(card()).toBeNull();
      vi.advanceTimersByTime(150);

      expect(card()?.textContent?.trim()).toBe('December 12, 2026');
      expect(card()?.querySelector('svg')).not.toBeNull();

      chip.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      expect(card()).toBeNull();
    });

    it('shows the relative day when the chip already shows the full date, as Notion does', async () => {
      await open(`Due <time data-blok-date="2026-12-12" data-blok-date-format="full">December 12, 2026</time>`);
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 11, 12, 10, 0) });
      const chip = chips()[0];

      expect(chip.textContent).toBe('December 12, 2026');
      hover(chip);
      vi.advanceTimersByTime(450);

      expect(card()?.textContent?.trim()).toBe('Today');
    });

    it('hides when the chip is pressed', async () => {
      const chip = await openWithTimers();

      // jsdom has no elementFromPoint; the rectangle selection reads it on mousedown.
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
      onTestFinished(() => {
        Reflect.deleteProperty(document, 'elementFromPoint');
      });

      hover(chip);
      vi.advanceTimersByTime(450);
      expect(card()).not.toBeNull();

      chip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(card()).toBeNull();
    });

    it('never shows on focus', async () => {
      const chip = await openWithTimers();

      chip.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      vi.advanceTimersByTime(1000);
      expect(card()).toBeNull();
    });
  });

  describe('date picker', () => {
    const editor = (): HTMLElement | null => document.querySelector('[data-blok-database-date-editor]');
    const press = (element: Element): void => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    };

    const openPicker = async (html = dateMentionHtml('2026-12-12'), readOnly = false): Promise<{ editorInstance: Runtime; chip: HTMLElement }> => {
      const editorInstance = new Blok({
        holder: state.holder,
        readOnly,
        tools: { paragraph: Paragraph },
        data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: `Due ${html}` } }] },
      }) as unknown as Runtime;

      state.editor = editorInstance;
      await editorInstance.isReady;
      await settle();

      return { editorInstance, chip: chips()[0] };
    };

    afterEach(() => {
      document.querySelectorAll('[data-blok-popover]').forEach((popover) => popover.remove());
    });

    it('opens the date picker on a click; a picked day updates the chip and is saved', async () => {
      const { editorInstance, chip } = await openPicker();

      press(chip);
      await vi.waitFor(() => expect(editor()).not.toBeNull());

      const day = document.querySelector('[data-blok-database-date-day="2026-12-20"]');

      expect(day).not.toBeNull();
      day?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();

      expect(chips()[0].getAttribute('data-blok-date')).toBe('2026-12-20');
      expect(chips()[0].textContent).toBe('Next Sunday');
      expect(editor()).not.toBeNull();

      const saved = await editorInstance.save();

      expect(saved.blocks[0].data.text).toEqual([{ text: 'Due ' }, { embed: { html: dateMentionHtml('2026-12-20') } }]);
    });

    it('removes the chip on Clear', async () => {
      const { editorInstance, chip } = await openPicker();

      press(chip);
      await vi.waitFor(() => expect(editor()).not.toBeNull());
      document.querySelector('[data-blok-database-date-clear]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();

      expect(chips()).toHaveLength(0);
      expect((await editorInstance.save()).blocks[0].data.text).toEqual([{ text: 'Due ' }]);
    });

    it('opens nothing in read-only mode', async () => {
      const { chip } = await openPicker(dateMentionHtml('2026-12-12'), true);

      press(chip);
      await settle();
      await settle();

      expect(editor()).toBeNull();
    });

    it('shows a time, an end date and a date format from the chip', async () => {
      await openPicker('<time data-blok-date="2026-12-12T09:00/2026-12-25T18:30" data-blok-date-format="full">x</time>');

      expect(chips()[0].textContent).toBe('December 12, 2026 9:00 AM → December 25, 2026 6:30 PM');
    });
  });
});
