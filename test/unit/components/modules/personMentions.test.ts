import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { personMentionHtml } from '../../../../src/shared/person-mention';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { MentionPeople, OutputData } from '../../../../types';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  readOnly: { toggle: (state?: boolean) => Promise<boolean> };
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

describe('live person mentions', () => {
  const state: { editor?: Runtime; holder?: HTMLDivElement } = {};

  beforeEach(() => {
    vi.clearAllMocks();
    state.holder = document.createElement('div');
    document.body.appendChild(state.holder);
  });

  afterEach(() => {
    state.editor?.destroy();
    state.holder?.remove();
    vi.restoreAllMocks();
  });

  const open = async (text: string, people?: MentionPeople): Promise<Runtime> => {
    const editor = new Blok({
      holder: state.holder,
      tools: { paragraph: Paragraph },
      data: { blocks: [{ id: 'p', type: 'paragraph', data: { text } }] },
      ...(people === undefined ? {} : { people }),
    }) as unknown as Runtime;

    state.editor = editor;
    await editor.isReady;
    await settle();
    await settle();

    return editor;
  };

  const chips = (): HTMLElement[] => Array.from(state.holder?.querySelectorAll<HTMLElement>('span[data-blok-person]') ?? []);

  it('paints a saved chip as one atomic piece with a dim "@", and saves it unchanged', async () => {
    const editor = await open(`Ask ${personMentionHtml('u1', 'Ada')}`);
    const [chip] = chips();

    expect(chip.getAttribute('contenteditable')).toBe('false');
    expect(chip.hasAttribute('data-blok-mutation-free')).toBe(true);
    expect(chip.textContent).toBe('@Ada');
    expect(chip.firstElementChild?.textContent).toBe('@');

    const saved = await editor.save();

    expect(saved.blocks[0].data.text).toEqual([{ text: 'Ask ' }, { embed: { html: personMentionHtml('u1', 'Ada') } }]);
  });

  it('shows the name the host has now, and saves it', async () => {
    const list = vi.fn(() => Promise.resolve([{ id: 'u1', name: 'Ada King' }]));
    const editor = await open(`Ask ${personMentionHtml('u1', 'Ada')} and ${personMentionHtml('u2', 'Bob')}`, { list });
    const [ada, bob] = chips();

    expect(ada.textContent).toBe('@Ada King');
    expect(bob.textContent).toBe('@Bob');
    expect(list).toHaveBeenCalledTimes(1);
    expect((await editor.save()).blocks[0].data.text).toEqual([
      { text: 'Ask ' },
      { embed: { html: personMentionHtml('u1', 'Ada King') } },
      { text: ' and ' },
      { embed: { html: personMentionHtml('u2', 'Bob') } },
    ]);
  });

  it('paints a chip added after load', async () => {
    await open('x', { list: () => [{ id: 'u1', name: 'Ada' }] });
    const paragraph = state.holder?.querySelector('[data-blok-element-content] > *');

    paragraph?.insertAdjacentHTML('beforeend', personMentionHtml('u1', 'Someone'));
    await settle();

    expect(chips()[0].textContent).toBe('@Ada');
    expect(chips()[0].getAttribute('contenteditable')).toBe('false');
  });

  it('asks a failing list once, not on every edit', async () => {
    const list = vi.fn(() => Promise.reject(new Error('down')));

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await open(`Ask ${personMentionHtml('u1', 'Ada')}`, { list });
    const paragraph = state.holder?.querySelector('[data-blok-element-content] > *');

    paragraph?.insertAdjacentText('beforeend', ' more');
    await settle();
    paragraph?.insertAdjacentText('beforeend', ' text');
    await settle();

    expect(list).toHaveBeenCalledTimes(1);
    expect(chips()[0].textContent).toBe('@Ada');
  });

  it('opens the person on a click, also when read-only', async () => {
    const openPerson = vi.fn();
    const editor = await open(`Ask ${personMentionHtml('u1', 'Ada')}`, { list: () => [], open: openPerson });

    chips()[0].click();
    expect(openPerson).toHaveBeenCalledWith('u1');

    await editor.readOnly.toggle(true);
    await settle();
    chips()[0].click();
    expect(openPerson).toHaveBeenCalledTimes(2);
  });

  describe('hover card', () => {
    const card = (): HTMLElement | null => document.querySelector('[data-blok-testid="person-mention-card"]');
    const people: MentionPeople = {
      me: () => 'u1',
      list: () => [
        { id: 'u1', name: 'Ada King', role: 'Workspace Owner', timeZone: 'UTC' },
        { id: 'u2', name: 'Bob Stone', role: 'Guest', email: 'bob@example.com', timeZone: 'Asia/Tokyo' },
      ],
    };

    const openWithTimers = async (): Promise<HTMLElement[]> => {
      await open(`${personMentionHtml('u1', 'Ada')} ${personMentionHtml('u2', 'Bob')}`, people);
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(Date.UTC(2026, 11, 15, 18, 19)) });

      return chips();
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it('shows the profile 400ms into a hover, as Notion does: name, role and local time', async () => {
      const [ada] = await openWithTimers();

      ada.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(399);
      expect(card()).toBeNull();
      vi.advanceTimersByTime(1);

      expect(card()?.querySelector('[data-blok-person-card-name]')?.textContent).toBe('Ada King (You)');
      expect(card()?.querySelector('[data-blok-person-card-role]')?.textContent).toBe('Workspace Owner');
      expect(card()?.querySelector('[data-blok-person-card-time]')?.textContent).toBe('6:19 PM local time');
      expect(card()?.querySelector('a[href^="mailto:"]')).toBeNull();
    });

    it('gives someone else an Email button and their own local time', async () => {
      const [, bob] = await openWithTimers();

      bob.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(400);

      expect(card()?.querySelector('[data-blok-person-card-name]')?.textContent).toBe('Bob Stone');
      expect(card()?.querySelector('[data-blok-person-card-time]')?.textContent).toBe('3:19 AM local time');
      expect(card()?.querySelector('a[href="mailto:bob@example.com"]')?.textContent).toBe('Email');
    });

    it('stays open while the pointer is on it; hides 200ms after leaving the chip, at once after leaving the card', async () => {
      const [ada] = await openWithTimers();

      ada.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(400);
      ada.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      vi.advanceTimersByTime(150);
      card()?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(500);
      expect(card()).not.toBeNull();

      card()?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      expect(card()).toBeNull();

      ada.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(400);
      ada.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      vi.advanceTimersByTime(199);
      expect(card()).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect(card()).toBeNull();
    });

    it('shows no card for a person the host does not know', async () => {
      await open(personMentionHtml('u9', 'Ghost'), people);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      chips()[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(1000);

      expect(card()).toBeNull();
    });
  });
});
