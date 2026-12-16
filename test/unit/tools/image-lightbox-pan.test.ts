import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openLightbox } from '../../../src/tools/image/ui';
import { cssValue } from '../helpers/css-value';

afterEach(() => {
  document.body.replaceChildren();
});

function dialog(): HTMLElement {
  return document.body.querySelector('.blok-image-lightbox') as HTMLElement;
}

function image(): HTMLImageElement {
  return document.body.querySelector('.blok-image-lightbox__image') as HTMLImageElement;
}

function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
  const full: DOMRect = {
    x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0,
    width: 0, height: 0, toJSON: () => ({}),
    ...rect,
  };
  // eslint-disable-next-line no-param-reassign -- test stub overrides DOM method on the element under test
  el.getBoundingClientRect = () => full;
}

// Default: the image overflows the screen by 800x600, so it can pan 400px / 300px each way.
function openWithCapture(
  imageRect: Partial<DOMRect> = { width: 1600, height: 1200 },
  screenRect: Partial<DOMRect> = { width: 800, height: 600 }
): () => void {
  const close = openLightbox({ url: 'https://example.com/pic.jpg', fileName: 'pic.jpg' });
  const d = dialog();
  d.setPointerCapture = (): void => undefined;
  d.releasePointerCapture = (): void => undefined;
  stubRect(image(), imageRect);
  stubRect(d, screenRect);
  return close;
}

function pointer(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', x: number, y: number): PointerEvent {
  return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true });
}

describe('openLightbox transform composition', () => {
  it('initial transform is translate(0,0) scale(1)', () => {
    const close = openWithCapture();
    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1)'));
    close();
  });
});

// Notion's lightbox: a click on the picture zooms to 150% and back; a drag pans only when
// zoomed, by the pointer's travel over the zoom (80px at 150% moves 53.33), and stays.
describe('openLightbox click and drag, as Notion', () => {
  /** A picture 400x300 in the middle of an 800x600 screen. */
  const openCentred = (): (() => void) => openWithCapture(
    { left: 200, top: 150, right: 600, bottom: 450, width: 400, height: 300 },
    { width: 800, height: 600 }
  );

  const clickAt = (x: number, y: number): void => {
    const d = dialog();

    d.dispatchEvent(pointer('pointerdown', x, y));
    d.dispatchEvent(pointer('pointerup', x, y));
    d.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
  };

  const zoomed = (): void => clickAt(400, 300);

  it('zooms to 150% on a click on the picture', () => {
    const close = openCentred();

    zoomed();

    expect(dialog()).not.toBeNull();
    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1.5)'));
    close();
  });

  it('goes back to fit on a second click on the picture', () => {
    const close = openCentred();

    zoomed();
    zoomed();

    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1)'));
    close();
  });

  it('closes on a click beside the picture', () => {
    const close = openCentred();

    clickAt(20, 20);

    expect(document.body.querySelector('.blok-image-lightbox')).toBeNull();
    close();
  });

  it('marks the dialog while zoomed, for its zoom-out cursor', () => {
    const close = openCentred();

    expect(dialog().hasAttribute('data-zoomed')).toBe(false);
    zoomed();
    expect(dialog().hasAttribute('data-zoomed')).toBe(true);
    close();
  });

  it('does not move the picture at fit', () => {
    const close = openCentred();
    const d = dialog();

    d.dispatchEvent(pointer('pointerdown', 400, 300));
    d.dispatchEvent(pointer('pointermove', 480, 340));

    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1)'));

    d.dispatchEvent(pointer('pointerup', 480, 340));
    close();
  });

  it('pans a zoomed picture by the travel over the zoom, and leaves it there', () => {
    const close = openCentred();
    const d = dialog();

    zoomed();
    d.dispatchEvent(pointer('pointerdown', 400, 300));
    d.dispatchEvent(pointer('pointermove', 480, 330));
    d.dispatchEvent(pointer('pointerup', 480, 330));

    expect(image().style.transform).toBe(cssValue('transform', 'translate(53.3333px, 20px) scale(1.5)'));
    close();
  });

  it('neither zooms nor closes on the click that ends a drag', () => {
    const close = openCentred();
    const d = dialog();

    zoomed();
    d.dispatchEvent(pointer('pointerdown', 400, 300));
    d.dispatchEvent(pointer('pointermove', 480, 330));
    d.dispatchEvent(pointer('pointerup', 480, 330));
    d.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 480, clientY: 330 }));

    expect(document.body.querySelector('.blok-image-lightbox')).not.toBeNull();
    expect(image().style.transform).toBe(cssValue('transform', 'translate(53.3333px, 20px) scale(1.5)'));
    close();
  });

  it('recenters on a zoom change from the bar', () => {
    const close = openCentred();
    const d = dialog();

    zoomed();
    d.dispatchEvent(pointer('pointerdown', 400, 300));
    d.dispatchEvent(pointer('pointermove', 480, 330));
    d.dispatchEvent(pointer('pointerup', 480, 330));
    d.querySelector<HTMLButtonElement>('[data-action="zoom-reset"]')?.click();

    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1)'));
    close();
  });

  it('pointerdown on toolbar does not start a drag', () => {
    const close = openCentred();
    const d = dialog();
    const zoomIn = d.querySelector<HTMLButtonElement>('[data-action="zoom-in"]');

    zoomed();
    zoomIn?.dispatchEvent(pointer('pointerdown', 500, 500));
    d.dispatchEvent(pointer('pointermove', 600, 600));
    d.dispatchEvent(pointer('pointerup', 600, 600));

    expect(image().style.transform).toBe(cssValue('transform', 'translate(0px, 0px) scale(1.5)'));
    close();
  });
});

describe('lightbox pan CSS', () => {
  const projectRoot = path.resolve(__dirname, '../../..');
  const mainCss = readFileSync(path.join(projectRoot, 'src/styles/main.css'), 'utf8');

  const ruleBody = (selectorPattern: RegExp): string => {
    const match = mainCss.match(selectorPattern);
    if (!match) throw new Error(`selector not found: ${selectorPattern}`);
    return match[1];
  };

  it('lightbox dialog shows Notion\'s zoom cursors and disables touch scrolling', () => {
    const body = ruleBody(/\.blok-image-lightbox\s*\{([^}]+)\}/);
    expect(body).toMatch(/cursor:\s*zoom-in/);
    expect(body).toMatch(/touch-action:\s*none/);
    expect(body).toMatch(/user-select:\s*none/);

    const zoomedBody = ruleBody(/\.blok-image-lightbox\[data-zoomed\]\s*\{([^}]+)\}/);
    expect(zoomedBody).toMatch(/cursor:\s*zoom-out/);
  });

  it('lightbox image ignores pointer events and disables transform transition while dragging', () => {
    const imgBody = ruleBody(/\.blok-image-lightbox__image\s*\{([^}]+)\}/);
    expect(imgBody).toMatch(/pointer-events:\s*none/);

    const dragImgBody = ruleBody(/\.blok-image-lightbox\.is-dragging\s+\.blok-image-lightbox__image\s*\{([^}]+)\}/);
    expect(dragImgBody).toMatch(/transition:\s*none/);
  });

  // The user's rule: nothing flies past its target and hops back.
  it('lightbox image transform transition never overshoots', () => {
    const imgBody = ruleBody(/\.blok-image-lightbox__image\s*\{([^}]+)\}/);
    const match = imgBody.match(/transition:\s*transform\s+\d+ms\s+cubic-bezier\(([^)]+)\)/);
    expect(match).not.toBeNull();
    const bezier = (match?.[1] ?? '').split(',').map((n) => parseFloat(n.trim()));
    expect(bezier).toHaveLength(4);
    expect(Math.max(bezier[1], bezier[3])).toBeLessThanOrEqual(1);
  });
});
