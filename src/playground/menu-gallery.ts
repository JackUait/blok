/**
 * The playground's Menus page: every menu in the menu geometry registry, opened live in a frame.
 * Two views: every menu in one language (/menus/<locale>), or one menu in every language
 * (/menus/menu/<id>). Menus and languages come from their registries, so new ones show up here.
 */
import { ALL_LOCALE_CODES } from '../components/i18n/locales/catalog';
import { MENU_SURFACES } from '../../test/playwright/fixtures/menu-geometry-surfaces';

/**
 * The frame reports by firing this on its own iframe element (same origin), never with
 * postMessage: a window message listener is one any frame could reach.
 */
export const MENU_FRAME_EVENT = 'blok-menu-frame';

const FRAME_URL = '/src/playground/menus-frame.html';
/** The menu geometry law's viewport, so a menu opens where its test opens it. */
const FRAME_WIDTH = 1400;
const FRAME_HEIGHT = 1000;
/** Space kept around the menu card inside its tile. */
const PAD = 8;
/** Each frame loads the whole editor, so only a few load at once. */
const MAX_LOADING = 3;
const FRAME_TIMEOUT_MS = 60_000;

export type MenusRoute = { view: 'locale'; locale: string } | { view: 'menu'; menu: string };

interface Box { x: number; y: number; width: number; height: number }

type FrameMessage = { state: 'open'; box: Box } | { state: 'error'; error: string };

interface MenuGalleryOptions {
  container: HTMLElement;
  /** Changes the URL to /menus/<subpath>. */
  navigate: (subpath: string) => void;
  subpath: string;
  surfaces?: ReadonlyArray<{ id: string }>;
  locales?: readonly string[];
  /** Calls back each time the element comes near the screen or leaves it. Returns a stop. */
  observe?: (element: Element, onChange: (near: boolean) => void) => (() => void) | void;
  /** The element is on screen now, not just near it. */
  inView?: (element: Element) => boolean;
}

export interface MenuGalleryHandle {
  setRoute: (subpath: string) => void;
}

export const parseMenusRoute = (subpath: string, locales: readonly string[], ids: readonly string[]): MenusRoute => {
  const [first, second] = subpath.split('/').filter(Boolean);

  if (first === 'menu') {
    return { view: 'menu', menu: second !== undefined && ids.includes(second) ? second : ids[0] };
  }

  return { view: 'locale', locale: first !== undefined && locales.includes(first) ? first : 'en' };
};

const languageName = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

const observeNearScreen = (element: Element, onChange: (near: boolean) => void): () => void => {
  const observer = new IntersectionObserver((entries) => {
    const last = entries.at(-1);

    if (last !== undefined) {
      onChange(last.isIntersecting);
    }
  }, { rootMargin: '400px 0px' });

  observer.observe(element);

  return () => observer.disconnect();
};

const onScreen = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();

  return rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);

  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
  node.textContent = text;

  return node;
};

const isFrameMessage = (data: unknown): data is FrameMessage => typeof data === 'object' && data !== null && ['open', 'error'].includes(String(Reflect.get(data, 'state')));

export const renderMenuGallery = (options: MenuGalleryOptions): MenuGalleryHandle => {
  const { container, navigate } = options;
  const surfaces = options.surfaces ?? MENU_SURFACES;
  const locales = options.locales ?? ALL_LOCALE_CODES;
  const observe = options.observe ?? observeNearScreen;
  const inView = options.inView ?? onScreen;
  const ids = surfaces.map((surface) => surface.id);

  /** The view on screen, and the language and menu each view last showed. */
  const state = { route: parseMenusRoute(options.subpath, locales, ids), lastLocale: 'en', lastMenu: ids[0] };
  /**
   * Cards near the screen waiting for a loading slot, in page order, and the frames loading now.
   * A card leaves `waiting` when it scrolls away, so a long scroll never queues the cards it passed.
   */
  const waiting: Array<{ figure: HTMLElement; mount: () => void }> = [];
  const loading = new Set<HTMLIFrameElement>();
  const pumping = { scheduled: false };

  /** Fills free slots, cards on screen first. */
  const pump = (): void => {
    while (loading.size < MAX_LOADING && waiting.length > 0) {
      const shown = waiting.findIndex((entry) => inView(entry.figure));

      waiting.splice(Math.max(0, shown), 1)[0]?.mount();
    }
  };

  /**
   * Pumps once the observers have reported every card of this scroll. Each card has its own
   * observer and each callback runs on its own, so pumping inside one hands the slots out
   * in callback order, before the cards on screen are even queued.
   */
  const schedulePump = (): void => {
    if (pumping.scheduled) {
      return;
    }
    pumping.scheduled = true;
    setTimeout(() => {
      pumping.scheduled = false;
      pump();
    });
  };

  const enqueue = (entry: { figure: HTMLElement; mount: () => void }): void => {
    const after = waiting.findIndex((other) => (entry.figure.compareDocumentPosition(other.figure) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);

    waiting.splice(after < 0 ? waiting.length : after, 0, entry);
  };

  const go = (subpath: string): void => {
    setRoute(subpath);
    navigate(subpath);
  };

  const card = (id: string, locale: string, title: string): HTMLElement => {
    const { route } = state;
    const figure = el('figure', { 'data-menu-card': '', 'data-menu-id': id, 'data-menu-locale': locale, 'data-menu-state': 'waiting' });
    const viewport = el('div', { 'data-menu-viewport': '' });
    const status = el('div', { 'data-menu-status': '' }, 'Opening…');
    const caption = el('figcaption');
    const name = route.view === 'locale' ? el('button', { type: 'button', 'data-menu-open-all': '', title: 'This menu in every language' }, title) : el('span', {}, title);
    const width = el('span', { 'data-menu-width': '' });

    if (route.view === 'locale') {
      name.addEventListener('click', () => go(`menu/${id}`));
    }
    viewport.append(status);
    caption.append(name, width);
    figure.append(viewport, caption);

    const mount = (): void => {
      stop?.();
      if (!figure.isConnected) {
        pump();

        return;
      }
      const frame = el('iframe', { src: `${FRAME_URL}?id=${encodeURIComponent(id)}&locale=${encodeURIComponent(locale)}`, title: `${id} (${locale})`, tabindex: '-1' });

      frame.style.width = `${FRAME_WIDTH}px`;
      frame.style.height = `${FRAME_HEIGHT}px`;
      figure.setAttribute('data-menu-state', 'loading');
      viewport.append(frame);
      const finish = (message: FrameMessage): void => {
        if (!loading.delete(frame)) {
          return;
        }
        clearTimeout(timer);
        if (message.state === 'open') {
          const { box } = message;

          figure.setAttribute('data-menu-state', 'open');
          status.remove();
          viewport.style.width = `${box.width + PAD * 2}px`;
          viewport.style.height = `${box.height + PAD * 2}px`;
          frame.style.left = `${-(box.x - PAD)}px`;
          frame.style.top = `${-(box.y - PAD)}px`;
          width.textContent = `${Math.round(box.width)}px`;
        } else {
          figure.setAttribute('data-menu-state', 'error');
          frame.remove();
          status.textContent = `Can't open in the browser: ${message.error}`;
        }
        pump();
      };
      const timer = setTimeout(() => finish({ state: 'error', error: `no answer in ${FRAME_TIMEOUT_MS / 1000}s` }), FRAME_TIMEOUT_MS);

      loading.add(frame);
      frame.addEventListener(MENU_FRAME_EVENT, (event) => {
        // Built in the frame's window, so `instanceof CustomEvent` is false here.
        const detail: unknown = Reflect.get(event, 'detail');

        if (isFrameMessage(detail)) {
          finish(detail);
        }
      });
    };

    const entry = { figure, mount };
    const stop = observe(figure, (near) => {
      const at = waiting.indexOf(entry);

      if (near && at < 0) {
        enqueue(entry);
        schedulePump();
      } else if (!near && at >= 0) {
        waiting.splice(at, 1);
      }
    });

    return figure;
  };

  const picker = (attr: string, label: string, values: readonly string[], current: string, text: (value: string) => string, onPick: (value: string) => void): HTMLLabelElement => {
    const wrap = el('label', { 'data-menu-field': '' });
    const select = el('select', { [attr]: '' });

    values.forEach((value) => select.append(el('option', { value }, text(value))));
    select.value = current;
    select.addEventListener('change', () => onPick(select.value));
    wrap.append(el('span', {}, label), select);

    return wrap;
  };

  const render = (): void => {
    const { route } = state;
    waiting.length = 0;
    // The old frames are gone and will never answer.
    loading.clear();
    container.replaceChildren();
    const header = el('header', { 'data-menu-header': '' });
    const heading = el('h2', {}, 'Menus');
    const note = el('p', {}, `${surfaces.length} menus, ${locales.length} languages. Each card is a live editor that opens its menu the way the menu geometry test does.`);
    const views = el('div', { 'data-menu-views': '', role: 'group', 'aria-label': 'View' });
    const byLocale = el('button', { type: 'button', 'data-menu-view': 'locale', 'aria-pressed': String(route.view === 'locale') }, 'Every menu');
    const byMenu = el('button', { type: 'button', 'data-menu-view': 'menu', 'aria-pressed': String(route.view === 'menu') }, 'Every language');

    byLocale.addEventListener('click', () => go(state.lastLocale));
    byMenu.addEventListener('click', () => go(`menu/${state.lastMenu}`));
    views.append(byLocale, byMenu);
    const controls = el('div', { 'data-menu-controls': '' });

    controls.append(views, route.view === 'locale'
      ? picker('data-menu-locale-picker', 'Language', locales, route.locale, (code) => `${languageName(code)} (${code})`, (code) => go(code))
      : picker('data-menu-picker', 'Menu', ids, route.menu, (id) => id, (id) => go(`menu/${id}`)));
    header.append(heading, note, controls);
    const grid = el('div', { 'data-menu-grid': '' });

    if (route.view === 'locale') {
      const { locale } = route;

      surfaces.forEach((surface) => grid.append(card(surface.id, locale, surface.id)));
    } else {
      const { menu } = route;

      locales.forEach((locale) => grid.append(card(menu, locale, `${languageName(locale)} (${locale})`)));
    }
    container.append(header, grid);
  };

  const setRoute = (subpath: string): void => {
    state.route = parseMenusRoute(subpath, locales, ids);
    if (state.route.view === 'locale') {
      state.lastLocale = state.route.locale;
    } else {
      state.lastMenu = state.route.menu;
    }
    render();
  };

  setRoute(options.subpath);

  return { setRoute };
};
