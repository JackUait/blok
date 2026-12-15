import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flashArrivalRow, holdPageHeight, waitForPageContent } from '../../../src/playground/page-host';

describe('holdPageHeight', () => {
  let resize: () => void = () => undefined;
  let bodyHeight = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    bodyHeight = 900;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resize = callback;
      }

      observe(): void {}

      disconnect(): void {}
    });
    vi.spyOn(document.body, 'getBoundingClientRect').mockImplementation(() => ({ height: bodyHeight } as DOMRect));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty('min-height');
  });

  it('keeps the document as tall as the page was, so a saved scroll is not clamped while it loads', () => {
    holdPageHeight(7800);

    expect(document.documentElement.style.minHeight).toBe('7800px');
  });

  it('lets go once the content is that tall again', () => {
    holdPageHeight(7800);
    bodyHeight = 7800;
    resize();

    expect(document.documentElement.style.minHeight).toBe('');
  });

  it('keeps holding while the content is still shorter', () => {
    holdPageHeight(7800);
    bodyHeight = 3000;
    resize();

    expect(document.documentElement.style.minHeight).toBe('7800px');
  });

  it('lets go after a while when the page came back shorter than it was', () => {
    holdPageHeight(7800);
    vi.advanceTimersByTime(5000);

    expect(document.documentElement.style.minHeight).toBe('');
  });
});

describe('waitForPageContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const settled = async (promise: Promise<void>): Promise<boolean> => {
    let done = false;

    void promise.then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);

    return done;
  };

  it('waits while the editor is still empty, so the incoming snapshot is not a blank page', async () => {
    const holder = document.createElement('div');

    document.body.append(holder);

    expect(await settled(waitForPageContent(holder, 1000))).toBe(false);
  });

  it('waits while the loading skeleton still owns the editor', async () => {
    const holder = document.createElement('div');

    holder.innerHTML = '<div data-blok-loading><div data-blok-element></div></div>';
    document.body.append(holder);

    expect(await settled(waitForPageContent(holder, 1000))).toBe(false);
  });

  it('lets go as soon as the blocks are in and the skeleton is gone', async () => {
    const holder = document.createElement('div');
    const wrapper = document.createElement('div');

    wrapper.setAttribute('data-blok-loading', '');
    holder.append(wrapper);
    document.body.append(holder);

    const wait = waitForPageContent(holder, 1000);

    wrapper.innerHTML = '<div data-blok-element></div>';
    wrapper.removeAttribute('data-blok-loading');

    expect(await settled(wait)).toBe(true);
  });

  it('gives up at the limit, so a slow page never stalls navigation', async () => {
    const holder = document.createElement('div');

    document.body.append(holder);

    const wait = waitForPageContent(holder, 1000);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await settled(wait)).toBe(true);
  });
});

describe('flashArrivalRow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const mount = (): { link: HTMLElement; animate: ReturnType<typeof vi.fn> } => {
    document.body.innerHTML = '<a data-blok-testid="page-link" href="/editor/page/go"><span data-blok-testid="page-title">Go</span></a>';

    const link = document.querySelector<HTMLElement>('[data-blok-testid="page-link"]');

    if (link === null) {
      throw new Error('no link');
    }

    const animate = vi.fn();

    Object.defineProperty(link, 'animate', { configurable: true, value: animate });

    return { link, animate };
  };

  it('fades a gray tint off the row you came back from, never a blue one', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) });
    const { animate } = mount();

    flashArrivalRow('go');

    expect(animate).toHaveBeenCalledTimes(1);
    const [keyframes] = animate.mock.calls[0] as [Array<Record<string, string>>];

    expect(keyframes[0].backgroundColor).toBe('var(--blok-fill-hover-overlay)');
    expect(keyframes[keyframes.length - 1].backgroundColor).toBe('transparent');
  });

  it('stays still when the user asked for reduced motion', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true }) });
    const { animate } = mount();

    flashArrivalRow('go');

    expect(animate).not.toHaveBeenCalled();
  });
});
