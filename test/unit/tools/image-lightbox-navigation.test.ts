import { describe, it, expect, vi, afterEach } from 'vitest';
import { simulateKeydown } from '../../helpers/simulate';

vi.mock('../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  show: vi.fn(),
}));

import { openLightbox } from '../../../src/tools/image/ui';
import { IconChevronLeft16, IconChevronRight16 } from '../../../src/components/icons';

afterEach(() => {
  document.querySelectorAll('[role="dialog"][aria-modal="true"]').forEach((el) => el.remove());
});

describe('openLightbox navigation', () => {
  it('does not render nav element when navigation is omitted', () => {
    const close = openLightbox({ url: 'https://x/a.png' });
    expect(document.querySelector('[data-role="lightbox-nav"]')).toBeNull();
    close();
  });

  it('does not render nav element when only one item supplied', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [{ url: 'https://x/a.png' }],
        startIndex: 0,
      },
    });
    expect(document.querySelector('[data-role="lightbox-nav"]')).toBeNull();
    close();
  });

  it('renders a nav container separate from the toolbar with prev and next buttons', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
        ],
        startIndex: 0,
      },
    });
    const nav = document.querySelector('[data-role="lightbox-nav"]');
    expect(nav).not.toBeNull();
    if (!nav) throw new Error('nav missing');
    const toolbar = document.querySelector('[data-role="lightbox-toolbar"]');
    expect(toolbar).not.toBeNull();
    expect(toolbar?.contains(nav)).toBe(false);
    expect(nav.querySelector('[data-action="lightbox-prev"]')).not.toBeNull();
    expect(nav.querySelector('[data-action="lightbox-next"]')).not.toBeNull();
    close();
  });

  it('nav container carries a class that positions it on the left', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
        ],
        startIndex: 0,
      },
    });
    const nav = document.querySelector<HTMLElement>('[data-role="lightbox-nav"]');
    if (!nav) throw new Error('nav missing');
    expect(nav.className).toContain('blok-image-lightbox__nav');
    close();
  });

  it('clicking next swaps the displayed image to the next item', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png', alt: 'a' },
          { url: 'https://x/b.png', alt: 'b' },
          { url: 'https://x/c.png', alt: 'c' },
        ],
        startIndex: 0,
      },
    });
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    if (!next) throw new Error('next missing');
    next.click();
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/b.png');
    expect(img.getAttribute('alt')).toBe('b');
    close();
  });

  it('clicking prev swaps the displayed image to the previous item', () => {
    const close = openLightbox({
      url: 'https://x/b.png',
      navigation: {
        items: [
          { url: 'https://x/a.png', alt: 'a' },
          { url: 'https://x/b.png', alt: 'b' },
        ],
        startIndex: 1,
      },
    });
    const prev = document.querySelector<HTMLButtonElement>('[data-action="lightbox-prev"]');
    if (!prev) throw new Error('prev missing');
    prev.click();
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/a.png');
    expect(img.getAttribute('alt')).toBe('a');
    close();
  });

  it('prev is disabled on first item, next is disabled on last item', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
        ],
        startIndex: 0,
      },
    });
    const prev = document.querySelector<HTMLButtonElement>('[data-action="lightbox-prev"]');
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    if (!prev || !next) throw new Error('nav buttons missing');
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    next.click();
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
    close();
  });

  it('ArrowRight key advances to next item, ArrowLeft goes back', () => {
    const close = openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
          { url: 'https://x/c.png' },
        ],
        startIndex: 0,
      },
    });
    simulateKeydown(document, 'ArrowRight');
    let img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(img?.getAttribute('src')).toBe('https://x/b.png');
    simulateKeydown(document, 'ArrowLeft');
    img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(img?.getAttribute('src')).toBe('https://x/a.png');
    close();
  });

  describe('in a right-to-left editor', () => {
    const openRtl = (): (() => void) => openLightbox({
      url: 'https://x/a.png',
      direction: 'rtl',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
          { url: 'https://x/c.png' },
        ],
        startIndex: 0,
      },
    });
    const shownSrc = (): string | null | undefined =>
      document.querySelector<HTMLImageElement>('[role="dialog"] img')?.getAttribute('src');

    it('ArrowLeft advances to the next item, ArrowRight goes back', () => {
      const close = openRtl();

      simulateKeydown(document, 'ArrowLeft');
      expect(shownSrc()).toBe('https://x/b.png');

      simulateKeydown(document, 'ArrowRight');
      expect(shownSrc()).toBe('https://x/a.png');
      close();
    });

    it('points the next button left and the previous button right', () => {
      const close = openRtl();
      const prev = document.querySelector('[data-action="lightbox-prev"]');
      const next = document.querySelector('[data-action="lightbox-next"]');

      const asMarkup = (svg: string): string => {
        const holder = document.createElement('div');

        holder.innerHTML = svg;

        return holder.innerHTML;
      };

      expect(prev?.innerHTML).toBe(asMarkup(IconChevronRight16));
      expect(next?.innerHTML).toBe(asMarkup(IconChevronLeft16));
      close();
    });
  });

  it('clicking nav buttons does not close the lightbox', () => {
    openLightbox({
      url: 'https://x/a.png',
      navigation: {
        items: [
          { url: 'https://x/a.png' },
          { url: 'https://x/b.png' },
        ],
        startIndex: 0,
      },
    });
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    if (!next) throw new Error('next missing');
    next.click();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();
  });

  describe('close-after-navigate FLIP origin', () => {
    const makeOrigin = (left: number): HTMLElement => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        left, top: 0, right: left + 100, bottom: 100, width: 100, height: 100, x: left, y: 0, toJSON: () => ({}),
      });
      return el;
    };

    afterEach(() => {
      vi.restoreAllMocks();
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
      document.querySelectorAll('div').forEach((el) => el.remove());
    });

    it('keeps the closing image when an arrow key lands during the close animation', () => {
      const fakeAnim = { onfinish: null, oncancel: null, cancel: () => {} } as unknown as Animation;
      Reflect.set(HTMLElement.prototype, 'animate', () => fakeAnim);
      const close = openLightbox({
        url: 'https://x/a.png',
        navigation: {
          items: [
            { url: 'https://x/a.png', alt: 'a' },
            { url: 'https://x/b.png', alt: 'b' },
          ],
          startIndex: 0,
        },
      });

      close();
      simulateKeydown(document, 'ArrowRight');

      const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
      expect(img?.getAttribute('src')).toBe('https://x/a.png');
    });

    it('morphs back into the navigated image thumbnail, not the one opened on', () => {
      // Web Animations API is absent in jsdom; stub a no-op so canAnimate() is true,
      // the FLIP close path (closeWithFlip) runs, and the dialog is not removed
      // (the fake animation never fires onfinish) so we can read the final transform.
      const fakeAnim = { onfinish: null, oncancel: null, cancel: () => {} } as unknown as Animation;
      Reflect.set(HTMLElement.prototype, 'animate', () => fakeAnim);

      const originA = makeOrigin(0); // thumbnail centre x = 50
      const originB = makeOrigin(1000); // thumbnail centre x = 1050

      const close = openLightbox({
        url: 'https://x/a.png',
        origin: originA,
        navigation: {
          items: [
            { url: 'https://x/a.png', alt: 'a', origin: originA },
            { url: 'https://x/b.png', alt: 'b', origin: originB },
          ],
          startIndex: 0,
        },
      });

      const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
      if (!next) throw new Error('next missing');
      next.click();

      close();

      // closeWithFlip commits the reverse-FLIP destination onto the displayed
      // image's inline transform. The displayed element's identity rect is the
      // jsdom zero-rect, so the translate equals the target thumbnail's centre:
      // image B → translate(1050px, 50px), image A would be translate(50px, 50px).
      const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
      if (!img) throw new Error('displayed image missing');
      expect(img.style.transform).toContain('translate(1050px, 50px)');
      expect(img.style.transform).not.toContain('translate(50px, 50px)');

      close();
    });
  });
});
