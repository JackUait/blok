import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MENU_FRAME_EVENT, parseMenusRoute, renderMenuGallery } from '../../../src/playground/menu-gallery';

const SURFACES = [{ id: 'block-menu' }, { id: 'toolbox' }, { id: 'database-row-menu' }, { id: 'at-menu' }];
const LOCALES = ['en', 'ru', 'hy'];

/**
 * Lets a test decide when cards come near the screen and when they leave.
 * `show` reports its cards in one observer task, then lets the task end.
 */
const manualObserver = (): { observe: (element: Element, onChange: (near: boolean) => void) => void; show: (...elements: Element[]) => void; hide: (element: Element) => void } => {
  const watched = new Map<Element, (near: boolean) => void>();

  return {
    observe: (element, onChange) => {
      watched.set(element, onChange);
    },
    show: (...elements) => {
      elements.forEach((element) => watched.get(element)?.(true));
      vi.advanceTimersByTime(0);
    },
    hide: (element) => watched.get(element)?.(false),
  };
};

const SIX = [...SURFACES, { id: 'toolbox-2' }, { id: 'toolbox-3' }];

const answer = (card: HTMLElement): void => {
  frameOf(card)?.dispatchEvent(new CustomEvent(MENU_FRAME_EVENT, { detail: { state: 'open', box: { x: 0, y: 0, width: 10, height: 10 } } }));
};

const cards = (container: HTMLElement): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('[data-menu-card]')];

const frameOf = (card: HTMLElement): HTMLIFrameElement | null => card.querySelector('iframe');

describe('menu gallery', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('parseMenusRoute', () => {
    it('reads a language, a menu, or falls back to English', () => {
      expect(parseMenusRoute('', LOCALES, ['toolbox'])).toEqual({ view: 'locale', locale: 'en' });
      expect(parseMenusRoute('ru', LOCALES, ['toolbox'])).toEqual({ view: 'locale', locale: 'ru' });
      expect(parseMenusRoute('xx', LOCALES, ['toolbox'])).toEqual({ view: 'locale', locale: 'en' });
      expect(parseMenusRoute('menu/toolbox', LOCALES, ['toolbox'])).toEqual({ view: 'menu', menu: 'toolbox' });
      expect(parseMenusRoute('menu/nope', LOCALES, ['toolbox'])).toEqual({ view: 'menu', menu: 'toolbox' });
    });
  });

  it('shows one card per registry menu in the chosen language, and mounts a frame only when the card is in view', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: 'ru', navigate: vi.fn(), observe: observer.observe });
    const list = cards(container);

    expect(list.map((card) => card.dataset.menuId)).toEqual(SURFACES.map((s) => s.id));
    expect(list.every((card) => card.dataset.menuLocale === 'ru')).toBe(true);
    expect(frameOf(list[0])).toBeNull();
    observer.show(list[0]);
    expect(frameOf(list[0])?.getAttribute('src')).toBe('/src/playground/menus-frame.html?id=block-menu&locale=ru');
  });

  it('lists every language in the picker and navigates when one is picked', () => {
    const navigate = vi.fn();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: '', navigate, observe: vi.fn() });
    const picker = container.querySelector<HTMLSelectElement>('select[data-menu-locale-picker]');

    expect([...picker?.options ?? []].map((option) => option.value)).toEqual(LOCALES);
    expect(picker?.value).toBe('en');
    if (picker !== null) {
      picker.value = 'hy';
      picker.dispatchEvent(new Event('change'));
    }
    expect(navigate).toHaveBeenCalledWith('hy');
    expect(cards(container).every((card) => card.dataset.menuLocale === 'hy')).toBe(true);
  });

  it('shows one menu in every language in the menu view', () => {
    const navigate = vi.fn();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: 'menu/toolbox', navigate, observe: vi.fn() });
    expect(cards(container).map((card) => `${card.dataset.menuId}/${card.dataset.menuLocale}`)).toEqual(['toolbox/en', 'toolbox/ru', 'toolbox/hy']);
    const picker = container.querySelector<HTMLSelectElement>('select[data-menu-picker]');

    expect([...picker?.options ?? []].map((option) => option.value)).toEqual(SURFACES.map((s) => s.id));
    if (picker !== null) {
      picker.value = 'at-menu';
      picker.dispatchEvent(new Event('change'));
    }
    expect(navigate).toHaveBeenCalledWith('menu/at-menu');
  });

  it('switches views with the view buttons, keeping the language or the menu', () => {
    const navigate = vi.fn();
    const handle = renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: 'ru', navigate, observe: vi.fn() });

    container.querySelector<HTMLButtonElement>('[data-menu-view="menu"]')?.click();
    expect(navigate).toHaveBeenLastCalledWith('menu/block-menu');
    handle.setRoute('menu/toolbox');
    container.querySelector<HTMLButtonElement>('[data-menu-view="locale"]')?.click();
    expect(navigate).toHaveBeenLastCalledWith('ru');
    expect(container.querySelector('[data-menu-view="locale"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('sizes a card to the opened menu and labels its width, or shows why it could not open', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const [first, second] = cards(container);

    observer.show(first);
    observer.show(second);
    const post = (card: HTMLElement, data: Record<string, unknown>): void => {
      frameOf(card)?.dispatchEvent(new CustomEvent(MENU_FRAME_EVENT, { detail: { id: card.dataset.menuId, locale: 'en', ...data } }));
    };

    post(first, { state: 'open', box: { x: 136, y: 94, width: 264.4, height: 250 } });
    post(second, { state: 'error', error: 'Timed out waiting for x' });
    expect(first.dataset.menuState).toBe('open');
    expect(first.querySelector('[data-menu-width]')?.textContent).toBe('264px');
    const viewport = first.querySelector<HTMLElement>('[data-menu-viewport]');

    expect(viewport?.style.width).toBe('280.4px');
    expect(frameOf(first)?.style.left).toBe('-128px');
    expect(frameOf(first)?.style.top).toBe('-86px');
    expect(second.dataset.menuState).toBe('error');
    expect(second.textContent).toContain("Can't open in the browser: Timed out waiting for x");
  });

  it('reads a report built in the frame, whose event comes from the frame\'s own window', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const [first] = cards(container);

    observer.show(first);
    const frame = frameOf(first);
    const FrameEvent = (frame?.contentWindow as (Window & typeof globalThis) | null)?.CustomEvent;

    expect(FrameEvent).toBeDefined();
    expect(FrameEvent).not.toBe(CustomEvent);
    if (frame === null || FrameEvent === undefined) {
      return;
    }
    frame.dispatchEvent(new FrameEvent(MENU_FRAME_EVENT, { detail: { id: 'block-menu', locale: 'en', state: 'open', box: { x: 0, y: 0, width: 10, height: 10 } } }));
    expect(first.dataset.menuState).toBe('open');
  });

  it('frees the loading slots when the view changes, so the new cards load', () => {
    const observer = manualObserver();
    const handle = renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });

    cards(container).forEach((card) => observer.show(card));
    handle.setRoute('ru');
    const [first] = cards(container);

    observer.show(first);
    expect(frameOf(first)).not.toBeNull();
  });

  it('loads at most three frames at once and starts the next when one reports', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SURFACES, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const list = cards(container);

    list.forEach((card) => observer.show(card));
    expect(list.map((card) => frameOf(card) !== null)).toEqual([true, true, true, false]);
    frameOf(list[0])?.dispatchEvent(new CustomEvent(MENU_FRAME_EVENT, { detail: { id: 'block-menu', locale: 'en', state: 'open', box: { x: 0, y: 0, width: 10, height: 10 } } }));
    expect(frameOf(list[3])).not.toBeNull();
  });

  it('gives a free slot to a card still near the screen, not to one scrolled past', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SIX, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const list = cards(container);

    list.slice(0, 5).forEach((card) => observer.show(card));
    observer.hide(list[3]);
    answer(list[0]);
    expect(frameOf(list[3])).toBeNull();
    expect(frameOf(list[4])).not.toBeNull();
  });

  it('loads a card in view before cards that are only near the screen', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SIX, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe, inView: (element) => element.getAttribute('data-menu-id') === 'toolbox-3' });
    const list = cards(container);

    list.forEach((card) => observer.show(card));
    answer(list[0]);
    expect(frameOf(list[5])).not.toBeNull();
    expect(frameOf(list[3])).toBeNull();
  });

  it('loads cards that come near the screen together in page order, whatever order they are reported in', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SIX, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const list = cards(container);

    observer.show(...[...list].reverse());
    expect(list.map((card) => frameOf(card) !== null)).toEqual([true, true, true, false, false, false]);
  });

  it('still loads a card that scrolled away and came back, once', () => {
    const observer = manualObserver();

    renderMenuGallery({ container, surfaces: SIX, locales: LOCALES, subpath: '', navigate: vi.fn(), observe: observer.observe });
    const list = cards(container);

    list.slice(0, 3).forEach((card) => observer.show(card));
    observer.show(list[3]);
    observer.hide(list[3]);
    observer.show(list[3]);
    observer.show(list[3]);
    observer.show(list[4]);
    answer(list[0]);
    expect(frameOf(list[3])).not.toBeNull();
    answer(list[1]);
    expect(list[3].querySelectorAll('iframe')).toHaveLength(1);
    expect(frameOf(list[4])).not.toBeNull();
  });
});
