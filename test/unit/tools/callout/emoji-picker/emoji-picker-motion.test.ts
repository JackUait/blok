import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmojiPicker } from '../../../../../src/tools/callout/emoji-picker';
import { loadEmojiData } from '../../../../../src/components/utils/emoji/emoji-data';
import { IconEmojiNavHeart20, IconHash20 } from '../../../../../src/components/icons';

vi.mock('../../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
}));

const EMOJI_MART_FIXTURE = {
  categories: [{ id: 'people', emojis: ['wave', 'smile'] }, { id: 'symbols', emojis: ['heart'] }],
  emojis: {
    heart: { id: 'heart', name: 'Red Heart', keywords: ['love'], skins: [{ native: '❤️', unified: '2764-fe0f' }], version: 1 },
    wave: { id: 'wave', name: 'Waving Hand', keywords: ['hello'], skins: [{ native: '👋', unified: '1f44b' }, { native: '👋🏻', unified: '1f44b-1f3fb' }], version: 1 },
    smile: { id: 'smile', name: 'Smiling Face', keywords: ['happy'], skins: [{ native: '😄', unified: '1f604' }], version: 1 },
  },
  aliases: {},
};

vi.mock('../../../../../src/components/utils/emoji/emoji-grid.json', async () => (await import('../../../components/utils/emoji/emoji-data.fixture')).emojiGridModule(EMOJI_MART_FIXTURE));
vi.mock('../../../../../src/components/utils/emoji/emoji-keywords.json', async () => (await import('../../../components/utils/emoji/emoji-data.fixture')).emojiKeywordsModule(EMOJI_MART_FIXTURE));

describe('EmojiPicker motion', () => {
  let picker: EmojiPicker;
  let anchor: HTMLDivElement;
  let root: HTMLElement;
  let reducedMotion: boolean;
  const animateDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
  const animated: HTMLElement[] = [];

  const get = <T extends HTMLElement>(selector: string): T => {
    const element = root.querySelector<T>(selector);

    if (element === null) {
      throw new Error(`Missing element: ${selector}`);
    }

    return element;
  };

  /** With motion, the grid takes a tone when the dial's circle lands on the toggle. */
  const land = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(1000);
  };

  /** Lays the element out at `top` in the body's scrolled content; the body's rect sits at 0. */
  const placeAt = (element: HTMLElement, top: number, height: number): void => {
    const body = get('[data-emoji-picker-body]');

    Object.defineProperties(element, {
      getBoundingClientRect: { configurable: true, value: () => new DOMRect(0, top - body.scrollTop, 0, height) },
      offsetHeight: { configurable: true, value: height },
    });
  };

  // Skin swaps only animate inside sections whose box meets the view, and jsdom
  // gives every box a zero height.
  const fillBodyWithFirstSection = (): void => {
    placeAt(get('[data-emoji-section]'), 0, 300);
  };

  const open = async (inline = false): Promise<void> => {
    picker = new EmojiPicker({
      inline, locale: 'en', i18n: { t: key => key },
      onSelect: vi.fn(), onRemove: vi.fn(),
    });
    root = picker.getElement();
    document.body.append(root);
    await picker.open(anchor);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    reducedMotion = false;
    animated.length = 0;
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: function (this: HTMLElement) {
        animated.push(this);

        return { cancel: vi.fn(), onfinish: null, finished: Promise.resolve() };
      },
    });
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('reduced-motion') && reducedMotion,
    })));
    localStorage.clear();
    anchor = document.createElement('div');
    anchor.contentEditable = 'true';
    anchor.tabIndex = 0;
    document.body.append(anchor);
    anchor.focus();
  });

  afterEach(() => {
    picker.close();
    root.remove();
    anchor.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();

    if (animateDescriptor === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'animate', animateDescriptor);
    }
  });

  it('draws the Symbols category with the category family, not the type-set hash', async () => {
    await open();
    const symbols = get('[data-emoji-nav="symbols"]');
    const drawing = (markup: string): string | undefined =>
      new DOMParser().parseFromString(markup, 'text/html').querySelector('svg')?.innerHTML;

    // A hash is a letterform among pictograms: it is the only nav icon a
    // reader sees as text, so it reads as a foreign mark in the row.
    expect(symbols.querySelector('svg')?.innerHTML).not.toBe(drawing(IconHash20));
    expect(symbols.querySelector('svg')?.innerHTML).toBe(drawing(IconEmojiNavHeart20));
    expect(symbols).toHaveAttribute('aria-label', 'tools.callout.emojiCategorySymbols');
  });

  it('uses the same optical canvas for category and action icons', async () => {
    await open();
    const category = get('[data-emoji-nav] svg');
    const actions = root.querySelectorAll('[data-emoji-picker-random] svg, [data-emoji-picker-remove] svg');

    expect(actions).toHaveLength(2);

    for (const action of actions) {
      expect(action.getAttribute('viewBox')).toBe(category.getAttribute('viewBox'));
    }
  });

  it('animates only changed, visible skin glyphs without moving the buttons or rebuilding the grid', async () => {
    await open();
    const body = get('[data-emoji-picker-body]');
    const hand = get<HTMLButtonElement>('[data-emoji-native]');
    const smile = body.querySelectorAll('[data-emoji-native]')[1];

    Object.defineProperties(body, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
    });
    fillBodyWithFirstSection();
    Object.defineProperties(hand, {
      offsetTop: { configurable: true, value: 60 },
      offsetHeight: { configurable: true, value: 36 },
    });
    body.scrollTop = 40;
    get<HTMLButtonElement>('[data-emoji-picker-skin-toggle]').click();
    get('[data-emoji-picker-skin-tone]').querySelectorAll('button')[1]?.click();
    await land();

    expect(animated.some(glyph => glyph.closest('[data-emoji-native]') === hand)).toBe(true);
    expect(animated).not.toContain(hand);
    expect(animated.some(glyph => glyph.closest('[data-emoji-native]') === smile)).toBe(false);
    expect(get('[data-emoji-native]')).toBe(hand);
    expect(hand.textContent).toBe('👋🏻');
    expect(body.scrollTop).toBe(40);
  });

  it.each([false, true])('updates skin tone without animating hidden glyphs (reduced motion: %s)', async reduce => {
    reducedMotion = reduce;
    await open();
    const body = get('[data-emoji-picker-body]');
    const hand = get<HTMLButtonElement>('[data-emoji-native]');

    Object.defineProperties(body, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
    });
    fillBodyWithFirstSection();
    Object.defineProperties(hand, {
      offsetTop: { configurable: true, value: reduce ? 20 : 180 },
      offsetHeight: { configurable: true, value: 36 },
    });
    get<HTMLButtonElement>('[data-emoji-picker-skin-toggle]').click();
    get('[data-emoji-picker-skin-tone]').querySelectorAll('button')[1]?.click();
    await land();

    expect(hand.textContent).toBe('👋🏻');
    expect(animated.some(glyph => glyph.closest('[data-emoji-native]') === hand)).toBe(false);
  });

  it('stops a pop that still runs when the tone changes again, and never asks a glyph for its animations', async () => {
    const pops: Array<{ element: HTMLElement; cancel: ReturnType<typeof vi.fn> }> = [];
    const asked = vi.fn(() => []);

    Object.defineProperty(HTMLElement.prototype, 'getAnimations', { configurable: true, value: asked });
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: function (this: HTMLElement) {
        const cancel = vi.fn();

        pops.push({ element: this, cancel });

        return { cancel, onfinish: null, finished: Promise.resolve() };
      },
    });
    try {
      await open();
      fillBodyWithFirstSection();
      Object.defineProperty(get('[data-emoji-picker-body]'), 'clientHeight', { configurable: true, value: 100 });
      Object.defineProperties(get('[data-emoji-native="👋"]'), {
        offsetTop: { configurable: true, value: 0 },
        offsetHeight: { configurable: true, value: 36 },
      });
      const glyph = get('[data-emoji-native="👋"] [data-emoji-skin-glyph]');
      const pick = async (index: number): Promise<void> => {
        get('[data-emoji-picker-skin-toggle]').click();
        root.querySelectorAll<HTMLButtonElement>('[data-emoji-picker-skin-tone] button')[index]?.click();
        await land();
      };

      await pick(1);
      const first = pops.filter(({ element }) => element === glyph);

      expect(glyph.textContent).toBe('👋🏻');
      expect(first).toHaveLength(1);
      await pick(0);

      expect(glyph.textContent).toBe('👋');
      expect(first[0]?.cancel).toHaveBeenCalledTimes(1);
      expect(asked).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
    }
  });

  it('closes the picker on Escape while the skin-tone dial is folding shut', async () => {
    await open();
    const toggle = get<HTMLButtonElement>('[data-emoji-picker-skin-toggle]');
    const tray = get('[data-emoji-picker-skin-tone]');

    toggle.click();
    get<HTMLButtonElement>('[data-emoji-picker-skin-tone] button[aria-label="tools.callout.skinTone 2"]').click();

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(tray.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(picker.isOpen()).toBe(false);
    expect(root.hidden).toBe(true);
  });

  it('keeps the stored skin tone on the inline grid after filtering and reopening', async () => {
    localStorage.setItem('blok-emoji-skin-tone', '1');
    await open(true);
    // "hello" is a keyword; the ":" trigger loads keywords before it searches.
    await loadEmojiData();

    expect(root.querySelector('[data-emoji-picker-skin-toggle]')).toBeNull();
    expect(get('[data-emoji-native]').textContent).toBe('👋🏻');
    picker.setQuery('hello');
    expect(root.querySelectorAll('[data-emoji-native]')).toHaveLength(1);
    expect(get('[data-emoji-native]').textContent).toBe('👋🏻');

    picker.setQuery('no-such-emoji');
    picker.setQuery('');
    expect(get('[data-emoji-native]').textContent).toBe('👋🏻');
    picker.close();
    await picker.open(anchor);
    expect(get('[data-emoji-native]').textContent).toBe('👋🏻');
  });

  it.each(['[data-emoji-nav]', '[data-emoji-native]'])('keeps the document caret when %s is pressed with the mouse inline', async selector => {
    await open(true);
    // jsdom has no scrollTo, and a category button scrolls the grid.
    Object.defineProperty(get('[data-emoji-picker-body]'), 'scrollTo', { configurable: true, value: vi.fn() });
    const button = get<HTMLButtonElement>(selector);
    // jsdom does not move focus on mousedown; a browser does unless it is prevented.
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    button.dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
    button.click();
    expect(anchor).toHaveFocus();
  });

  it('does not offer a clear action that only clears the hidden field in inline mode', async () => {
    await open(true);
    picker.setQuery('no-such-emoji');

    expect(get('[data-emoji-picker-empty]').querySelector('button')).toBeNull();
    expect(anchor).toHaveFocus();
  });

  it('keeps the empty-state illustration decorative and the clear action usable', async () => {
    await open();
    picker.setQuery('no-such-emoji');
    const empty = get('[data-emoji-picker-empty]');

    expect(empty.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    const clear = empty.querySelector('button');

    if (clear === null) {
      throw new Error('Missing clear action');
    }

    clear.click();
    expect(get<HTMLInputElement>('input')).toHaveValue('');
    expect(get<HTMLInputElement>('input')).toHaveFocus();
    expect(get('[data-emoji-native]').textContent).toBe('👋');
  });
});
