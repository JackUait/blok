import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmojiTrigger } from '../../../../../../src/components/modules/blockEvents/composers/emojiTrigger';
import { createBlock, createBlokModules, setCaret } from './emojiTrigger.fixture';
import type { ProcessedEmoji } from '../../../../../../src/components/utils/emoji/emoji-data';

/**
 * A real emoji dataset load is slow and, under concurrent test
 * runs, flaky (see emojiTrigger.test.ts's identical rationale). "fire" and
 * "raised_hand" cover every query these tests type, and raised_hand's six
 * skins let handleInput actually open the (mocked) menu for the skin-tone
 * tests — a search that matches nothing would close it before commit() runs,
 * which would make "closes the menu after committing" pass for the wrong
 * reason (already closed, not closed BY commit).
 */
const MOCK_EMOJI_MART_DATA = {
  default: {
    categories: [
      { id: 'nature', emojis: ['fire'] },
      { id: 'people', emojis: ['raised_hand'] },
    ],
    emojis: {
      fire: { id: 'fire', name: 'Fire', keywords: ['hot', 'flame'], skins: [{ native: '🔥', unified: '1f525' }], version: 1 },
      raised_hand: {
        id: 'raised_hand',
        name: 'Raised Hand',
        keywords: ['hand'],
        skins: [
          { native: '✋', unified: '270b' },
          { native: '✋🏻', unified: '270b-1f3fb' },
          { native: '✋🏼', unified: '270b-1f3fc' },
          { native: '✋🏽', unified: '270b-1f3fd' },
          { native: '✋🏾', unified: '270b-1f3fe' },
          { native: '✋🏿', unified: '270b-1f3ff' },
        ],
        version: 1,
      },
    },
    aliases: {},
  },
};

vi.mock('../../../../../../src/components/utils/emoji/emoji-grid.json', async () => (await import('../../../utils/emoji/emoji-data.fixture')).emojiGridModule(MOCK_EMOJI_MART_DATA.default));
vi.mock('../../../../../../src/components/utils/emoji/emoji-keywords.json', async () => (await import('../../../utils/emoji/emoji-data.fixture')).emojiKeywordsModule(MOCK_EMOJI_MART_DATA.default));

interface MockEmojiPickerOptions {
  onSelect: (native: string) => void;
  onRemove: () => void;
  i18n: { t: (key: string) => string };
  locale: string;
  inline?: boolean;
}

/** Same stub strategy as emojiTrigger.test.ts: a real EmojiPicker needs window.matchMedia, which jsdom lacks. */
const mockPickerElement = document.createElement('div');
/** Captures the options object EmojiTrigger passes to `new EmojiPicker(...)` — the mouse path's onSelect is only reachable through this, mirroring emojiTrigger.test.ts's own use of it to assert `.inline`. */
const mockPickerConstructor = vi.fn<(options: MockEmojiPickerOptions) => void>();
const mockPickerOpen = vi.fn<(anchor: HTMLElement, anchorRect?: DOMRect) => Promise<void>>().mockResolvedValue(undefined);
const mockPickerSetQuery = vi.fn<(query: string) => void>();
const mockPickerClose = vi.fn<() => void>();

vi.mock('../../../../../../src/tools/callout/emoji-picker', () => ({
  prefetchEmojiPickerData: vi.fn(),
  EmojiPicker: vi.fn(function emojiPickerMock(options: MockEmojiPickerOptions) {
    mockPickerConstructor(options);

    return {
      open: mockPickerOpen,
      setQuery: mockPickerSetQuery,
      close: mockPickerClose,
      getElement: () => mockPickerElement,
      isOpen: () => true,
    };
  }),
}));

const FIRE: ProcessedEmoji = {
  id: 'fire', name: 'Fire', keywords: ['hot'], native: '🔥', skins: ['🔥'], category: 'nature',
};
const HAND: ProcessedEmoji = {
  id: 'raised_hand', name: 'Raised Hand', keywords: ['hand'], native: '✋',
  skins: ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'], category: 'people',
};

describe('EmojiTrigger — insertion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPickerOpen.mockResolvedValue(undefined);
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('replaces the typed ":fi" with the emoji character', async () => {
    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    trigger.commit(FIRE);

    expect(block.currentInput?.textContent).toBe('🔥');
  });

  it('replaces the span and closes the menu when the tap that picks has cleared the current block', async () => {
    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);
    const modules = createBlokModules(block);
    const trigger = new EmojiTrigger(modules);

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    Object.assign(modules.BlockManager, {
      currentBlock: undefined,
      setCurrentBlockByChildNode: (node: Node) => block.holder.contains(node) ? block : undefined,
    });
    mockPickerConstructor.mock.calls[0][0].onSelect('🔥');

    expect(block.currentInput?.textContent).toBe('🔥');
    expect(trigger.opened).toBe(false);
  });

  it('keeps the text before and after the span', async () => {
    const block = createBlock('a :fi b');

    document.body.appendChild(block.holder);
    setCaret(block, 5);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    trigger.commit(FIRE);

    expect(block.currentInput?.textContent).toBe('a 🔥 b');
  });

  it('leaves the caret directly after the inserted emoji', async () => {
    const block = createBlock('a :fi');

    document.body.appendChild(block.holder);
    setCaret(block, 5);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    trigger.commit(FIRE);

    const range = window.getSelection()?.getRangeAt(0);

    expect(range?.collapsed).toBe(true);
    expect(range?.startOffset).toBe('a 🔥'.length);
  });

  it('applies the saved skin tone', async () => {
    localStorage.setItem('blok-emoji-skin-tone', '3');

    const block = createBlock(':ha');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'a', isComposing: false } as InputEvent);
    trigger.commit(HAND);

    expect(block.currentInput?.textContent).toBe('✋🏽');
  });

  it('falls back to the default skin when the stored tone is out of range', async () => {
    localStorage.setItem('blok-emoji-skin-tone', '4');

    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    trigger.commit(FIRE);

    expect(block.currentInput?.textContent).toBe('🔥');
  });

  /**
   * The sub-step before the write keeps the emoji apart from the keystrokes
   * that opened the menu. The stop after it keeps the next keystroke out of
   * the emoji's step. The text seen at each call shows which side it is on.
   */
  it('starts an undo sub-step before the DOM write and stops capturing after it', async () => {
    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const modules = createBlokModules(block);
    const trigger = new EmojiTrigger(modules);
    const calls: Array<[string, string | null]> = [];

    vi.mocked(modules.YjsManager.startSubStep).mockImplementation(() => {
      calls.push(['startSubStep', block.currentInput?.textContent ?? null]);
    });
    vi.mocked(modules.YjsManager.stopCapturing).mockImplementation(() => {
      calls.push(['stopCapturing', block.currentInput?.textContent ?? null]);
    });

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);
    trigger.commit(FIRE);

    expect(calls).toEqual([
      ['startSubStep', ':fi'],
      ['stopCapturing', '🔥'],
    ]);
  });

  it('closes the menu after committing', async () => {
    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);

    expect(trigger.opened).toBe(true);

    trigger.commit(FIRE);

    expect(trigger.opened).toBe(false);
  });

  /**
   * Nothing else in this file ever calls the picker's onSelect — commit()
   * (the keyboard path) never touches it. A regression on the single wiring
   * line in ensurePicker() (e.g. reverting to Task 6's `onSelect: () =>
   * this.close()`) would pass every other test here. mockPickerConstructor
   * captures the real options object EmojiTrigger builds, so calling its
   * onSelect exercises exactly what a real mouse click on a picker button
   * would trigger.
   */
  it('wires the picker constructor onSelect to insert the mouse-picked emoji', async () => {
    const block = createBlock(':fi');

    document.body.appendChild(block.holder);
    setCaret(block, 3);

    const trigger = new EmojiTrigger(createBlokModules(block));

    await trigger.handleInput({ inputType: 'insertText', data: 'i', isComposing: false } as InputEvent);

    const call = mockPickerConstructor.mock.calls[0];

    if (call === undefined) {
      throw new Error('EmojiPicker was never constructed');
    }

    const [options] = call;

    // The picker resolves skin tone itself (getSkinnedNative) before calling
    // back, so a real click delivers an already-skinned native — not a
    // ProcessedEmoji — which is why this goes through onSelect directly
    // rather than through commit().
    options.onSelect('🎉');

    expect(block.currentInput?.textContent).toBe('🎉');
    expect(trigger.opened).toBe(false);
  });
});
