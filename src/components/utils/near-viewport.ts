import { createInertDiv } from './inert-html';

// Starts about a screen early, so media is ready by the time it scrolls in.
const NEAR_MARGIN = '1000px 0px';
const ON_SCREEN_MARGIN = '0px';

interface Start {
  run: () => void;
  print: boolean;
}

const waiting = new Map<Element, Set<Start>>();
/** One observer for the whole page. `holds` counts the pages still opening. */
const shared: { observer: IntersectionObserver | null; holds: number } = { observer: null, holds: 0 };

const stopObserving = (): void => {
  if (shared.observer === null) return;
  shared.observer.disconnect();
  shared.observer = null;
  window.removeEventListener('beforeprint', startPrinted);
};

const forget = (el: Element): void => {
  waiting.delete(el);
  shared.observer?.unobserve(el);
  // The map holds its elements, so nothing may stay behind.
  if (waiting.size === 0) stopObserving();
};

const start = (el: Element): void => {
  // Undefined for a batch the browser queued before a cancel.
  const starts = waiting.get(el);

  if (starts === undefined) return;
  forget(el);
  starts.forEach(({ run }) => {
    try {
      run();
    } catch (error) {
      // One broken start must not stop the others in the batch.
      queueMicrotask(() => {
        throw error;
      });
    }
  });
};

function startPrinted(): void {
  [...waiting]
    .filter(([, starts]) => [...starts].some(({ print }) => print))
    .forEach(([el]) => start(el));
}

/** An observer's margin cannot change, so a new margin needs a new observer. */
const observeAll = (): void => {
  stopObserving();
  if (waiting.size === 0 || typeof IntersectionObserver === 'undefined') return;
  const observer = new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting).forEach((entry) => start(entry.target));
  }, { rootMargin: shared.holds > 0 ? ON_SCREEN_MARGIN : NEAR_MARGIN });

  shared.observer = observer;
  waiting.forEach((_starts, el) => observer.observe(el));
  window.addEventListener('beforeprint', startPrinted);
};

/**
 * Runs `run` once, when `el` comes near the viewport; while a page opens,
 * only when `el` is on the screen. Without IntersectionObserver it runs at once.
 * @param el - the element to watch; it may be attached later
 * @param run - starts the media
 * @param options - more about this start
 * @param options.print - also start before the page is printed
 * @returns a cancel; call it when `el` is thrown away, or it is kept alive.
 */
export function whenNearViewport(el: Element, run: () => void, { print = false }: { print?: boolean } = {}): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    run();

    return () => undefined;
  }
  const own: Start = { run, print };
  const starts = waiting.get(el) ?? new Set<Start>();

  starts.add(own);
  waiting.set(el, starts);
  if (shared.observer === null) {
    observeAll();
  } else {
    shared.observer.observe(el);
  }

  return () => {
    // Its element may wait again for another start.
    if (starts.delete(own) && starts.size === 0 && waiting.get(el) === starts) forget(el);
  };
}

/**
 * Keeps media off the screen from starting while a page opens, so it does
 * not slow down the first screen. Every hold must end: it counts for all editors.
 * @returns the release; safe to call twice
 */
export const holdEarlyMedia = (): (() => void) => {
  const held = { on: true };

  shared.holds += 1;
  if (shared.holds === 1) observeAll();

  return () => {
    if (!held.on) return;
    held.on = false;
    shared.holds -= 1;
    if (shared.holds === 0) observeAll();
  };
};

/**
 * A picture without a text, which the browser loads only near the screen.
 * `loading` comes before `src`: an address set first starts the download at once.
 * @param src - a checked address
 */
export const createLazyImage = (src: string): HTMLImageElement => {
  const image = document.createElement('img');

  image.setAttribute('loading', 'lazy');
  image.src = src;
  image.alt = '';

  return image;
};

const HAS_IMAGE = /<img\b/i;

/**
 * Fills `el` with saved HTML whose pictures load only near the screen.
 * Reading the HTML back needs `withoutLazyMarks`.
 * @param target - an element of the page
 * @param html - HTML that was already sanitized
 */
export const fillWithLazyImages = (target: HTMLElement, html: string): void => {
  const el = target;

  if (!HAS_IMAGE.test(html)) {
    el.innerHTML = html;

    return;
  }
  // Parsed in the page, a picture would start before it could be marked.
  const parsed = createInertDiv();

  parsed.innerHTML = html;
  parsed.querySelectorAll('img').forEach((image) => image.setAttribute('loading', 'lazy'));
  el.replaceChildren(...parsed.childNodes);
};

/**
 * The HTML without the marks of `fillWithLazyImages`, for saving.
 * @param html - HTML read from the page
 */
export const withoutLazyMarks = (html: string): string => {
  if (!HAS_IMAGE.test(html)) {
    return html;
  }
  const parsed = createInertDiv();

  parsed.innerHTML = html;
  parsed.querySelectorAll('img').forEach((image) => image.removeAttribute('loading'));

  return parsed.innerHTML;
};
