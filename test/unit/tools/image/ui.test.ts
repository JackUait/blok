import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  show: vi.fn(),
}));

import { renderImage, renderCaption, renderCaptionRow, renderAltPill, openLightbox } from '../../../../src/tools/image/ui';
import * as tooltip from '../../../../src/components/utils/tooltip';
import { simulateKeydown, simulateMousedown } from '../../../helpers/simulate';

describe('renderImage', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('marks the image as a block-menu surface', () => {
    const image = renderImage({ url: 'https://x/y.png' }).querySelector('img');

    expect(image?.hasAttribute('data-blok-block-context-menu')).toBe(true);
  });

  it('loads the picture only when it nears the viewport', () => {
    const image = renderImage({ url: 'https://x/y.png' }).querySelector('img');

    expect(image?.getAttribute('loading')).toBe('lazy');
  });

  it('returns figure with <img> carrying url and alt; width is set on figure so container fits image', () => {
    const fig = renderImage({ url: 'https://x/y.png', alt: 'photo', width: 60, alignment: 'center' });
    const img = fig.querySelector('img');
    expect(img).not.toBeNull();
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
    expect(img.getAttribute('alt')).toBe('photo');
    expect(fig.style.width).toBe('60%');
    expect(img.style.width).toBe('');
  });

  it('omits inline figure width when omitted so CSS size preset applies', () => {
    const fig = renderImage({ url: 'https://x/y.png' });
    const img = fig.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(fig.style.width).toBe('');
    expect(img.style.width).toBe('');
  });

  it('sets text-align on figure per alignment so caption inherits and aligns with image', () => {
    expect(renderImage({ url: 'u', alignment: 'left' }).style.textAlign).toBe('left');
    expect(renderImage({ url: 'u', alignment: 'center' }).style.textAlign).toBe('center');
    expect(renderImage({ url: 'u', alignment: 'right' }).style.textAlign).toBe('right');
  });

  it('does not force display:flex on figure (CSS inline-block shifts figure on page)', () => {
    const fig = renderImage({ url: 'u', alignment: 'right' });
    expect(fig.style.display).not.toBe('flex');
  });

  it('does not apply margin-inline on img — figure itself shifts via root text-align so container fits image', () => {
    const leftImg = renderImage({ url: 'u', alignment: 'left', width: 60 }).querySelector('img');
    const rightImg = renderImage({ url: 'u', alignment: 'right', width: 60 }).querySelector('img');
    if (!leftImg || !rightImg) throw new Error('img missing');
    expect(leftImg.style.marginLeft).toBe('');
    expect(leftImg.style.marginRight).toBe('');
    expect(rightImg.style.marginLeft).toBe('');
    expect(rightImg.style.marginRight).toBe('');
  });

  it('renders alt as empty string when missing', () => {
    const fig = renderImage({ url: 'u' });
    const img = fig.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('alt')).toBe('');
  });

  it('stamps the circle shape for image.css to round, with no inline radius', () => {
    const fig = renderImage({ url: 'x', crop: { x: 0, y: 0, w: 100, h: 100, shape: 'circle' } });
    const wrapper = fig.querySelector<HTMLElement>('[data-role="image-crop"]');
    if (!wrapper) throw new Error('wrapper missing');
    expect(wrapper.style.borderRadius).toBe('');
    expect(wrapper.dataset.shape).toBe('circle');
  });

  it('stamps the ellipse shape for image.css to round, with no inline radius', () => {
    const fig = renderImage({ url: 'x', crop: { x: 0, y: 0, w: 100, h: 100, shape: 'ellipse' } });
    const wrapper = fig.querySelector<HTMLElement>('[data-role="image-crop"]');
    if (!wrapper) throw new Error('wrapper missing');
    expect(wrapper.style.borderRadius).toBe('');
    expect(wrapper.dataset.shape).toBe('ellipse');
  });

  it('does not set border-radius for default rect crop', () => {
    const fig = renderImage({ url: 'x', crop: { x: 0, y: 0, w: 50, h: 50 } });
    const wrapper = fig.querySelector<HTMLElement>('[data-role="image-crop"]');
    if (!wrapper) throw new Error('wrapper missing');
    expect(wrapper.style.borderRadius).toBe('');
  });

  it('emits max-width:none on cropped img so the global preflight (img{max-width:100%}) does not clamp the scaled image', () => {
    // Regression: global rule in main.css gives every editor <img> max-width:100%.
    // That silently clobbers the crop wrapper's intended width:333% scaling,
    // shrinking the source to wrapper size and — combined with negative margin —
    // shifting the visible region entirely out of the wrapper. Result: a crop
    // that looked right in the preview renders as a different (or empty) region.
    const fig = renderImage({ url: 'x', crop: { x: 45, y: 10, w: 30, h: 60 } });
    const img = fig.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');
    expect(img.style.maxWidth).toBe('none');
  });

  it('refines wrapper aspect-ratio from natural pixel dims once img loads so non-square sources do not distort', () => {
    // The raw crop values x,y,w,h are percentages of the INTRINSIC image. A wrapper
    // aspect of w/h only matches the crop-region pixel aspect when the natural image
    // is square. For a 2000×1000 natural source with a full crop (w=h=100), the
    // crop-region aspect is 2:1; the wrapper must reflect that, otherwise the
    // contained img (width:(100/w)*100%, height:(100/h)*100% of wrapper) gets
    // stretched to wrapper aspect and appears squashed vertically.
    const fig = renderImage({ url: 'x', crop: { x: 0, y: 0, w: 100, h: 100 } });
    const img = fig.querySelector<HTMLImageElement>('img');
    const wrapper = fig.querySelector<HTMLElement>('[data-role="image-crop"]');
    if (!img || !wrapper) throw new Error('dom missing');
    Object.defineProperty(img, 'naturalWidth', { value: 2000, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 1000, configurable: true });
    img.dispatchEvent(new Event('load'));
    // Expected aspect = (w*NW)/(h*NH) = (100*2000)/(100*1000)
    expect(wrapper.style.aspectRatio.replace(/\s+/g, '')).toBe(`${100 * 2000}/${100 * 1000}`);
  });

  it('drops explicit img height so the contained image keeps its natural aspect inside the wrapper', () => {
    // Explicit `height: (100/h)*100%` collapses to wrapper.height × factor, which
    // combined with the width percent forces the img into the wrapper's aspect
    // regardless of intrinsic dims. Letting height default preserves natural aspect.
    const fig = renderImage({ url: 'x', crop: { x: 10, y: 20, w: 50, h: 40 } });
    const img = fig.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');
    expect(img.style.height).toBe('');
  });

  it('offsets the cropped source via transform (not margin) so horizontal and vertical shifts use the same reference frame', () => {
    // CSS gotcha: margin-left/-top percentages BOTH resolve against the
    // containing block's WIDTH. Using margin-top:-(y/h)*100% therefore shifts
    // the image by (y/h) * wrapperWidth instead of the intended
    // (y/h) * wrapperHeight, producing a vertically mis-cropped region.
    //
    // transform:translate(-x%,-y%) resolves percentages against the element's
    // OWN box, so -x%/img-width and -y%/img-height both resolve correctly
    // regardless of wrapper aspect.
    const fig = renderImage({ url: 'x', crop: { x: 45, y: 10, w: 30, h: 60 } });
    const img = fig.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');
    expect(img.style.marginLeft).toBe('');
    expect(img.style.marginTop).toBe('');
    expect(img.style.transform).toBe('translate(-45%, -10%)');
  });
});

describe('renderCaption', () => {
  it('returns a contenteditable element with placeholder attribute', () => {
    const el = renderCaption({ value: '', placeholder: 'Write a caption…', readOnly: false });
    expect(el.getAttribute('contenteditable')).toBe('true');
    expect(el.getAttribute('data-placeholder')).toBe('Write a caption…');
    expect(el.textContent).toBe('');
  });

  it('renders text and respects readOnly by setting contenteditable=false', () => {
    const el = renderCaption({ value: 'hello', placeholder: 'p', readOnly: true });
    expect(el.textContent).toBe('hello');
    expect(el.getAttribute('contenteditable')).toBe('false');
  });

  it('forces text-align:start so the caption starts at its inline start regardless of image alignment', () => {
    const el = renderCaption({ value: '', placeholder: 'p', readOnly: false });
    expect(el.style.textAlign).toBe('start');
  });
});

describe('renderCaptionRow', () => {
  const baseCaption = { value: '', placeholder: 'p', readOnly: false };
  const EN_MAP: Record<string, string> = {
    'tools.image.altEdit': 'Edit alt text',
    'tools.image.altButton': 'Alt',
  };
  const i18n = { t: (k: string) => EN_MAP[k] ?? k, has: (k: string) => k in EN_MAP };

  it('wraps caption with class blok-image-caption-row and contains the caption element', () => {
    const row = renderCaptionRow({ caption: baseCaption, i18n });
    expect(row.classList.contains('blok-image-caption-row')).toBe(true);
    expect(row.querySelector('.blok-image-caption')).not.toBeNull();
  });

  it('renders no alt button — alt lives on the image as a pill', () => {
    const row = renderCaptionRow({ caption: baseCaption, i18n });

    expect(row.querySelector('[data-action="alt-edit"]')).toBeNull();
  });
});

describe('renderAltPill', () => {
  const noopFn = (): void => undefined;

  afterEach(() => vi.clearAllMocks());

  it('reads "Add alt text" when alt is missing, with no tag and no extra marks', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });

    expect(pill.getAttribute('data-action')).toBe('alt-edit');
    expect(pill.getAttribute('data-state')).toBe('missing');
    expect(pill.getAttribute('aria-pressed')).toBe('false');
    // Named by its visible text, so a voice user saying "click Add alt text" hits it.
    expect(pill.hasAttribute('aria-label')).toBe(false);
    expect(pill.textContent).toBe('Add alt text');
    expect(pill.querySelector('.blok-image-alt-pill__label')).toBeNull();
    expect(pill.querySelector('.blok-image-alt-pill__help, .blok-image-alt-pill__mark')).toBeNull();
  });

  it('says only "Alt" when alt is set, so it covers as little of the picture as it can', () => {
    const pill = renderAltPill({ alt: 'Pink yarn mascot', onOpen: noopFn, isEditorOpen: () => false });

    expect(pill.textContent).toBe('Alt');
    expect(pill.getAttribute('data-state')).toBe('set');
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(pill.querySelector('.blok-image-alt-pill__label')?.textContent).toBe('Alt');
    expect(pill.querySelector('.blok-image-alt-pill__text')).toBeNull();
    expect(pill.querySelector('svg')).toBeNull();
  });

  it('opens the editor on click without bubbling to the block', () => {
    const onOpen = vi.fn();
    const parent = document.createElement('div');
    const parentClick = vi.fn();
    parent.addEventListener('click', parentClick);
    const pill = renderAltPill({ onOpen, isEditorOpen: () => false });
    parent.appendChild(pill);
    pill.click();

    expect(onOpen).toHaveBeenCalledOnce();
    expect(parentClick).not.toHaveBeenCalled();
  });

  it('shows the explaining hint on hover only, never on focus', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });
    pill.dispatchEvent(new FocusEvent('focus'));

    expect(tooltip.show).not.toHaveBeenCalled();

    pill.dispatchEvent(new MouseEvent('mouseenter'));

    expect(tooltip.show).toHaveBeenCalledTimes(1);
    const content = vi.mocked(tooltip.show).mock.calls[0][1];

    expect(content instanceof HTMLElement ? content.textContent : content).toContain('What is alt text?');
  });

  it('starts the hint at the tag\'s left edge, not centred under it', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });
    pill.dispatchEvent(new MouseEvent('mouseenter'));

    expect(vi.mocked(tooltip.show).mock.calls[0][2]).toMatchObject({ align: 'start' });
  });

  it('keeps the hint close to the tag: 4px, not the default 10', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });
    pill.dispatchEvent(new MouseEvent('mouseenter'));

    expect(vi.mocked(tooltip.show).mock.calls[0][2]).toMatchObject({ gap: 4 });
  });

  it('gives the hint its own class so it wraps as a short paragraph, not one long line', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });
    pill.dispatchEvent(new MouseEvent('mouseenter'));
    const content = vi.mocked(tooltip.show).mock.calls[0][1];

    expect(content instanceof HTMLElement && content.classList.contains('blok-image-alt-hint')).toBe(true);
  });

  it('does not show the hint while the alt editor is open', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => true });
    pill.dispatchEvent(new MouseEvent('mouseenter'));
    pill.dispatchEvent(new FocusEvent('focus'));

    expect(tooltip.show).not.toHaveBeenCalled();
  });

  it('hides the hint when the pointer leaves', () => {
    const pill = renderAltPill({ onOpen: noopFn, isEditorOpen: () => false });
    pill.dispatchEvent(new MouseEvent('mouseleave'));

    expect(tooltip.hide).toHaveBeenCalled();
  });
});

describe('openLightbox', () => {
  afterEach(() => {
    document.querySelectorAll('[role="dialog"][aria-modal="true"]').forEach((el) => el.remove());
  });

  it('appends a dialog to document.body and removes it on close', () => {
    const close = openLightbox({ url: 'https://x/y.png', alt: 'pic' });
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog).not.toBeNull();
    if (!dialog) throw new Error('dialog missing');
    const img = dialog.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
    expect(img.getAttribute('alt')).toBe('pic');
    close();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });

  it('closes on Escape key', () => {
    openLightbox({ url: 'u' });
    simulateKeydown(document, 'Escape');
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });

  it('pressing "-" zooms out', () => {
    const close = openLightbox({ url: 'u' });
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!img) throw new Error('img missing');
    simulateKeydown(document, '-');
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBeLessThan(1);
    close();
  });

  it('pressing "+" zooms in', () => {
    const close = openLightbox({ url: 'u' });
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!img) throw new Error('img missing');
    simulateKeydown(document, '+');
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBeGreaterThan(1);
    close();
  });

  it('pressing "=" (unshifted plus) also zooms in', () => {
    const close = openLightbox({ url: 'u' });
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!img) throw new Error('img missing');
    simulateKeydown(document, '=');
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBeGreaterThan(1);
    close();
  });

  it('keyboard shortcuts do not fire after lightbox closes', () => {
    const close = openLightbox({ url: 'u' });
    close();
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(img).toBeNull();
    expect(() => simulateKeydown(document, '+')).not.toThrow();
  });

  it('closes on backdrop click', () => {
    openLightbox({ url: 'u' });
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    if (!(dialog instanceof HTMLElement)) throw new Error('dialog missing');
    dialog.click();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });

  it('renders bottom toolbar with zoom-out, zoom-reset, zoom-in, download, collapse buttons', () => {
    const close = openLightbox({ url: 'u' });
    const toolbar = document.querySelector('[data-role="lightbox-toolbar"]');
    expect(toolbar).not.toBeNull();
    if (!toolbar) throw new Error('toolbar missing');
    expect(toolbar.querySelector('[data-action="zoom-out"]')).not.toBeNull();
    expect(toolbar.querySelector('[data-action="zoom-reset"]')).not.toBeNull();
    expect(toolbar.querySelector('[data-action="zoom-in"]')).not.toBeNull();
    expect(toolbar.querySelector('[data-action="lightbox-download"]')).not.toBeNull();
    expect(toolbar.querySelector('[data-action="lightbox-collapse"]')).not.toBeNull();
    close();
  });

  it('zoom-reset button shows current zoom (initially 100%)', () => {
    const close = openLightbox({ url: 'u' });
    const reset = document.querySelector<HTMLButtonElement>('[data-action="zoom-reset"]');
    if (!reset) throw new Error('reset missing');
    expect(reset.textContent).toContain('100%');
    close();
  });

  it('clicking zoom-in increases zoom and updates label', () => {
    const close = openLightbox({ url: 'u' });
    const zoomIn = document.querySelector<HTMLButtonElement>('[data-action="zoom-in"]');
    const reset = document.querySelector<HTMLButtonElement>('[data-action="zoom-reset"]');
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!zoomIn || !reset || !img) throw new Error('elements missing');
    zoomIn.click();
    expect(reset.textContent).not.toContain('100%');
    expect(img.style.transform).toMatch(/scale\(([^)]+)\)/);
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBeGreaterThan(1);
    close();
  });

  it('clicking zoom-out decreases zoom', () => {
    const close = openLightbox({ url: 'u' });
    const zoomOut = document.querySelector<HTMLButtonElement>('[data-action="zoom-out"]');
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!zoomOut || !img) throw new Error('elements missing');
    zoomOut.click();
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBeLessThan(1);
    close();
  });

  it('clicking zoom-reset after zooming returns to 100%', () => {
    const close = openLightbox({ url: 'u' });
    const zoomIn = document.querySelector<HTMLButtonElement>('[data-action="zoom-in"]');
    const reset = document.querySelector<HTMLButtonElement>('[data-action="zoom-reset"]');
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    if (!zoomIn || !reset || !img) throw new Error('elements missing');
    zoomIn.click();
    zoomIn.click();
    reset.click();
    expect(reset.textContent).toContain('100%');
    const match = img.style.transform.match(/scale\(([^)]+)\)/);
    if (!match) throw new Error('no scale');
    expect(parseFloat(match[1])).toBe(1);
    close();
  });

  it('clicking collapse closes the lightbox', () => {
    openLightbox({ url: 'u' });
    const collapse = document.querySelector<HTMLButtonElement>('[data-action="lightbox-collapse"]');
    if (!collapse) throw new Error('collapse missing');
    collapse.click();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });

  it('toolbar clicks do not close the lightbox', () => {
    const close = openLightbox({ url: 'u' });
    const zoomIn = document.querySelector<HTMLButtonElement>('[data-action="zoom-in"]');
    if (!zoomIn) throw new Error('zoom-in missing');
    zoomIn.click();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();
    close();
  });

  it('download button fetches a blob and triggers a same-origin download without opening a page', async () => {
    const blob = new Blob(['data'], { type: 'image/png' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => blob })));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const close = openLightbox({ url: 'https://x/y.png', fileName: 'pic.png' });
    const download = document.querySelector<HTMLButtonElement>('[data-action="lightbox-download"]');
    if (!download) throw new Error('download missing');

    // Observe the real download mechanism: an anchor appended to the body.
    // Capture it on append and spy on that specific instance's click (a public
    // seam on the generated element, not the shared prototype).
    const appended: HTMLAnchorElement[] = [];
    const clicks: HTMLAnchorElement[] = [];
    const appendSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation(<T extends Node>(node: T): T => {
        if (node instanceof HTMLAnchorElement) {
          const anchor: HTMLAnchorElement = node;
          appended.push(anchor);
          vi.spyOn(anchor, 'click').mockImplementation(() => {
            clicks.push(anchor);
          });
        }

        return node;
      });

    download.click();
    // Let the fetch → blob → object-url microtasks settle.
    await vi.waitFor(() => expect(appended).toHaveLength(1));

    const anchor = appended[0];
    // Downloads from the same-origin object url, so `download` is honored...
    expect(anchor.getAttribute('href')).toBe('blob:fake');
    expect(anchor.getAttribute('download')).toBe('pic.png');
    // ...and it must NOT open a new tab — that is what showed the image page.
    expect(anchor.getAttribute('target')).toBeNull();
    expect(anchor.getAttribute('rel')).toBe('noopener');
    // The anchor was actually triggered and then detached again.
    expect(clicks).toEqual([anchor]);
    expect(anchor.isConnected).toBe(false);

    appendSpy.mockRestore();
    close();
  });
});

import { renderOverlay } from '../../../../src/tools/image/ui';

const noop = (): void => undefined;
const OVERLAY_EN_MAP: Record<string, string> = {
  'tools.image.alignment': 'Alignment',
  'tools.image.alignmentLeftAria': 'Align left',
  'tools.image.alignmentCenterAria': 'Align center',
  'tools.image.alignmentRightAria': 'Align right',
  'tools.image.toggleCaption': 'Toggle caption',
  'tools.image.replace': 'Replace image',
  'tools.image.crop': 'Crop',
  'tools.image.viewFullscreen': 'View full screen',
  'tools.image.downloadOriginal': 'Download original',
  'tools.image.moreOptions': 'More options',
  'blockSettings.delete': 'Delete',
};
const overlayI18n = {
  t: (k: string) => OVERLAY_EN_MAP[k] ?? k,
  has: (k: string) => k in OVERLAY_EN_MAP,
};
const makeOverlayOpts = (over: Partial<Parameters<typeof renderOverlay>[0]> = {}) => ({
  state: { alignment: 'center' as const, captionVisible: true, size: 'md' as const },
  onAlign: noop,
  onSize: noop,
  onReplace: noop,
  onDelete: noop,
  onDownload: noop,
  onFullscreen: noop,
  onCopyUrl: noop,
  onToggleCaption: noop,
  onCrop: noop,
  i18n: overlayI18n,
  ...over,
});

describe('renderOverlay', () => {
  it('groups the actions into layout, edit and view islands, in order', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    const islands = Array.from(overlay.querySelectorAll<HTMLElement>(':scope > [data-island]'));

    expect(islands.map((i) => i.dataset.island)).toEqual(['layout', 'edit', 'view']);
    const actions = (i: HTMLElement): string[] =>
      Array.from(i.querySelectorAll<HTMLElement>(':scope > button[data-action], :scope > div > button[data-action="align-trigger"]'))
        .map((b) => b.dataset.action ?? '');

    expect(actions(islands[0])).toEqual(['align-trigger', 'caption-toggle']);
    expect(actions(islands[1])).toEqual(['crop', 'replace']);
    expect(actions(islands[2])).toEqual(['fullscreen', 'download', 'more']);
  });

  it('never re-shows a tooltip when an animation ends: nothing moves, so nothing needs re-anchoring', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    const crop = overlay.querySelector<HTMLElement>('[data-action="crop"]');
    if (!crop) throw new Error('crop missing');
    crop.dispatchEvent(new MouseEvent('mouseenter'));
    vi.mocked(tooltip.show).mockClear();

    overlay.dispatchEvent(new Event('animationend'));

    expect(tooltip.show).not.toHaveBeenCalled();
  });

  it('draws dividers in CSS, not as elements', () => {
    const overlay = renderOverlay(makeOverlayOpts());

    expect(overlay.querySelector('.blok-image-toolbar__divider')).toBeNull();
  });

  it('keeps the hidden delete alias outside the islands', () => {
    const overlay = renderOverlay(makeOverlayOpts());

    expect(overlay.querySelector('[data-action="delete"]')?.parentElement).toBe(overlay);
  });

  it('exposes data-action buttons for each command', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    expect(overlay.querySelector('[data-action="align-trigger"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="replace"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="delete"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="download"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="fullscreen"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="more"]')).not.toBeNull();
    expect(overlay.querySelector('[data-action="caption-toggle"]')).not.toBeNull();
  });

  it('does not render alt button — it lives next to the caption', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    expect(overlay.querySelector('[data-action="alt"]')).toBeNull();
  });

  it('renders a single alignment trigger — no inline pill buttons', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    expect(overlay.querySelectorAll('[data-action="align-trigger"]').length).toBe(1);
    expect(overlay.querySelector('[data-action="align-full"]')).toBeNull();
    // Pill options exist only inside the popover (hidden by default).
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!popover) throw new Error('popover missing');
    expect(popover.hidden).toBe(true);
  });

  it('align popover does not reuse the toolbar pill class that overrides [hidden] via display:inline-flex', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!popover) throw new Error('popover missing');
    expect(popover.classList.contains('blok-image-toolbar__pill')).toBe(false);
    expect(popover.classList.contains('blok-image-toolbar__align-popover')).toBe(true);
  });

  it('trigger reflects current alignment via data-current', () => {
    const overlay = renderOverlay(makeOverlayOpts({ state: { alignment: 'right', captionVisible: true, size: 'md' } }));
    const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    if (!trigger) throw new Error('trigger missing');
    expect(trigger.getAttribute('data-current')).toBe('right');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('clicking trigger opens popover with three options', () => {
    const overlay = renderOverlay(makeOverlayOpts());
    const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!trigger || !popover) throw new Error('dom missing');
    trigger.click();
    expect(popover.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(popover.querySelector('[data-action="align-left"]')).not.toBeNull();
    expect(popover.querySelector('[data-action="align-center"]')).not.toBeNull();
    expect(popover.querySelector('[data-action="align-right"]')).not.toBeNull();
    expect(popover.querySelector('[data-action="align-full"]')).toBeNull();
  });

  it('aria-pressed inside popover reflects current alignment', () => {
    const overlay = renderOverlay(makeOverlayOpts({ state: { alignment: 'right', captionVisible: true, size: 'md' } }));
    overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]')?.click();
    const right = overlay.querySelector<HTMLButtonElement>('[data-action="align-right"]');
    const left = overlay.querySelector<HTMLButtonElement>('[data-action="align-left"]');
    expect(right?.getAttribute('aria-pressed')).toBe('true');
    expect(left?.getAttribute('aria-pressed')).toBe('false');
  });

  it('clicking an option calls onAlign with that value and closes the popover', () => {
    const onAlign = vi.fn();
    const overlay = renderOverlay(makeOverlayOpts({ onAlign }));
    const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!trigger || !popover) throw new Error('dom missing');
    trigger.click();
    overlay.querySelector<HTMLButtonElement>('[data-action="align-right"]')?.click();
    expect(onAlign).toHaveBeenCalledWith('right');
    expect(popover.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes the popover', () => {
    document.body.innerHTML = '';
    const overlay = renderOverlay(makeOverlayOpts());
    document.body.appendChild(overlay);
    const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!trigger || !popover) throw new Error('dom missing');
    trigger.click();
    expect(popover.hidden).toBe(false);
    simulateKeydown(document, 'Escape');
    expect(popover.hidden).toBe(true);
  });

  describe('JS tooltips (no native browser title)', () => {
    const EXPECTED_LABELS: Record<string, string> = {
      'align-trigger': 'Alignment',
      'caption-toggle': 'Toggle caption',
      'replace': 'Replace image',
      'fullscreen': 'View full screen',
      'download': 'Download original',
      'more': 'More options',
    };

    it('no button inside overlay sets a native title attribute (prevents browser tooltip)', () => {
      const overlay = renderOverlay(makeOverlayOpts());
      overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]')?.click();
      overlay.querySelectorAll('button').forEach((btn) => {
        expect(btn.hasAttribute('title')).toBe(false);
      });
    });

    it('registers JS tooltip via onHover for each toolbar button with its accessible label', () => {
      vi.mocked(tooltip.onHover).mockClear();
      const overlay = renderOverlay(makeOverlayOpts());
      for (const [action, label] of Object.entries(EXPECTED_LABELS)) {
        const btn = overlay.querySelector<HTMLElement>(`[data-action="${action}"]`);
        if (!btn) throw new Error(`button missing: ${action}`);
        const called = vi.mocked(tooltip.onHover).mock.calls.some(
          ([el, content, options]) => el === btn && content === label && options?.placement === 'top'
        );
        expect(called, `no hint above ${action}`).toBe(true);
      }
    });

    it('registers JS tooltip on each alignment popover option', () => {
      vi.mocked(tooltip.onHover).mockClear();
      const overlay = renderOverlay(makeOverlayOpts());
      const ALIGN_LABELS: Record<string, string> = {
        'align-left': 'Align left',
        'align-center': 'Align center',
        'align-right': 'Align right',
      };
      for (const [action, label] of Object.entries(ALIGN_LABELS)) {
        const btn = overlay.querySelector<HTMLElement>(`[data-action="${action}"]`);
        if (!btn) throw new Error(`option missing: ${action}`);
        const called = vi.mocked(tooltip.onHover).mock.calls.some(
          ([el, content, options]) => el === btn && content === label && options?.placement === 'top'
        );
        expect(called, `no hint above ${action}`).toBe(true);
      }
    });
  });

  describe('alignment tooltip suppression while popover open', () => {
    it('hides tooltip when popover opens so Alignment hint disappears', () => {
      vi.mocked(tooltip.hide).mockClear();
      const overlay = renderOverlay(makeOverlayOpts());
      document.body.appendChild(overlay);
      const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
      const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
      if (!trigger || !popover) throw new Error('dom missing');
      trigger.click();
      // Observable effect of opening: popover becomes visible and the tooltip is hidden.
      expect(popover.hidden).toBe(false);
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(tooltip.hide).toHaveBeenCalled();
    });

    it('marks image tool root with data-align-open while popover is open so overlay stays visible', () => {
      document.body.innerHTML = '';
      const root = document.createElement('div');
      root.setAttribute('data-blok-tool', 'image');
      const overlay = renderOverlay(makeOverlayOpts());
      root.appendChild(overlay);
      document.body.appendChild(root);
      const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
      if (!trigger) throw new Error('trigger missing');
      expect(root.getAttribute('data-align-open')).not.toBe('true');
      trigger.click();
      expect(root.getAttribute('data-align-open')).toBe('true');
      trigger.click();
      expect(root.getAttribute('data-align-open')).not.toBe('true');
    });

    it('marks popover with data-blok-popover-opened while open so hover on trigger suppresses tooltip', () => {
      const overlay = renderOverlay(makeOverlayOpts());
      document.body.appendChild(overlay);
      const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
      const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
      if (!trigger || !popover) throw new Error('dom missing');
      expect(popover.getAttribute('data-blok-popover-opened')).not.toBe('true');
      trigger.click();
      expect(popover.getAttribute('data-blok-popover-opened')).toBe('true');
      trigger.click();
      expect(popover.getAttribute('data-blok-popover-opened')).not.toBe('true');
    });

    it('hides tooltip when an alignment option is clicked so option hint disappears immediately', () => {
      const onAlign = vi.fn();
      const overlay = renderOverlay(makeOverlayOpts({ onAlign }));
      document.body.appendChild(overlay);
      const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
      const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
      if (!trigger || !popover) throw new Error('dom missing');
      trigger.click();
      vi.mocked(tooltip.hide).mockClear();
      overlay.querySelector<HTMLButtonElement>('[data-action="align-center"]')?.click();
      // Observable effect of selecting an option: alignment applied, popover closed, tooltip hidden.
      expect(onAlign).toHaveBeenCalledWith('center');
      expect(popover.hidden).toBe(true);
      expect(tooltip.hide).toHaveBeenCalled();
    });

    it.each([
      'caption-toggle',
      'replace',
      'crop',
      'fullscreen',
      'download',
    ])('hides tooltip when %s button is clicked so hint disappears (button may unmount on click)', (action) => {
      const overlay = renderOverlay(makeOverlayOpts());
      document.body.appendChild(overlay);
      vi.mocked(tooltip.hide).mockClear();
      overlay.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
      expect(tooltip.hide).toHaveBeenCalled();
    });
  });

  it('clicking outside the overlay closes the popover', () => {
    document.body.innerHTML = '';
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const overlay = renderOverlay(makeOverlayOpts());
    document.body.appendChild(overlay);
    const trigger = overlay.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    if (!trigger || !popover) throw new Error('dom missing');
    trigger.click();
    expect(popover.hidden).toBe(false);
    simulateMousedown(outside);
    expect(popover.hidden).toBe(true);
  });
});

describe('English fallback when i18n is omitted', () => {
  afterEach(() => {
    document.querySelectorAll('[role="dialog"][aria-modal="true"]').forEach((el) => el.remove());
  });

  it('lightbox dialog aria-label falls back to "Image preview"', () => {
    const close = openLightbox({ url: 'u' });
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog?.getAttribute('aria-label')).toBe('Image preview');
    close();
  });

  it('lightbox toolbar aria-label falls back to "Image preview controls"', () => {
    const close = openLightbox({ url: 'u' });
    const toolbar = document.querySelector('[data-role="lightbox-toolbar"]');
    expect(toolbar?.getAttribute('aria-label')).toBe('Image preview controls');
    close();
  });

  it('lightbox zoom/reset/download/copy/exit buttons fall back to English labels', () => {
    const close = openLightbox({ url: 'u' });
    const expectLabel = (action: string, label: string): void => {
      const btn = document.querySelector<HTMLElement>(`[data-action="${action}"]`);
      expect(btn?.getAttribute('aria-label')).toBe(label);
    };
    expectLabel('zoom-out', 'Zoom out');
    expectLabel('zoom-in', 'Zoom in');
    expectLabel('zoom-reset', 'Reset zoom');
    expectLabel('lightbox-download', 'Download');
    expectLabel('lightbox-copy-url', 'Copy URL');
    expectLabel('lightbox-collapse', 'Exit full screen');
    close();
  });

  it('overlay action buttons fall back to English labels', () => {
    const noop = (): void => undefined;
    const overlay = renderOverlay({
      state: { alignment: 'center', captionVisible: true, size: 'md' },
      onAlign: noop,
      onSize: noop,
      onReplace: noop,
      onDelete: noop,
      onDownload: noop,
      onFullscreen: noop,
      onCopyUrl: noop,
      onToggleCaption: noop,
      onCrop: noop,
    });
    const expectLabel = (action: string, label: string): void => {
      const btn = overlay.querySelector<HTMLElement>(`[data-action="${action}"]`);
      expect(btn?.getAttribute('aria-label')).toBe(label);
    };
    expectLabel('caption-toggle', 'Toggle caption');
    expectLabel('replace', 'Replace image');
    expectLabel('crop', 'Edit');
    expectLabel('fullscreen', 'View full screen');
    expectLabel('download', 'Download original');
    expectLabel('more', 'More options');
  });

  it('overlay alignment trigger and popover options fall back to English aria-labels', () => {
    const noop = (): void => undefined;
    const overlay = renderOverlay({
      state: { alignment: 'center', captionVisible: true, size: 'md' },
      onAlign: noop,
      onSize: noop,
      onReplace: noop,
      onDelete: noop,
      onDownload: noop,
      onFullscreen: noop,
      onCopyUrl: noop,
      onToggleCaption: noop,
      onCrop: noop,
    });
    const trigger = overlay.querySelector<HTMLElement>('[data-action="align-trigger"]');
    expect(trigger?.getAttribute('aria-label')).toBe('Alignment');
    trigger?.click();
    const popover = overlay.querySelector<HTMLElement>('[data-role="align-popover"]');
    expect(popover?.getAttribute('aria-label')).toBe('Alignment');
    const optLabels: Record<string, string> = {
      'align-left': 'Align left',
      'align-center': 'Align center',
      'align-right': 'Align right',
    };
    for (const [action, label] of Object.entries(optLabels)) {
      const btn = overlay.querySelector<HTMLElement>(`[data-action="${action}"]`);
      expect(btn?.getAttribute('aria-label')).toBe(label);
    }
  });
});

describe('renderImage with variants', () => {
  const variants = [
    { url: 'https://x/a.avif', mimeType: 'image/avif' },
    { url: 'https://x/a.webp', mimeType: 'image/webp' },
    { url: 'https://x/a.jpg', mimeType: 'image/jpeg' },
  ];

  it('wraps the img in a picture with one source per better format, best first', () => {
    const picture = renderImage({ url: 'https://x/a.jpg', variants }).querySelector('picture');

    if (!picture) throw new Error('no picture');
    expect(Array.from(picture.querySelectorAll('source')).map((s) => [s.getAttribute('type'), s.getAttribute('srcset')]))
      .toEqual([['image/avif', 'https://x/a.avif'], ['image/webp', 'https://x/a.webp']]);
    expect(picture.querySelector('img')?.getAttribute('src')).toBe('https://x/a.jpg');
    expect(picture.style.display).toBe('contents');
  });

  it('keeps the crop wrapper around the picture', () => {
    const figure = renderImage({ url: 'https://x/a.jpg', variants, crop: { x: 10, y: 10, w: 50, h: 50 } });

    expect(figure.querySelector('[data-role="image-crop"] > picture > img')).not.toBeNull();
  });

  it('renders a bare img when there are no variants', () => {
    expect(renderImage({ url: 'https://x/a.jpg' }).querySelector('picture')).toBeNull();
  });
});

describe('renderImage with stale variants', () => {
  it('shows the url, not the variants, when the url is not one of them', () => {
    const figure = renderImage({ url: 'https://x/NEW.jpg', variants: [
      { url: 'https://x/a.avif', mimeType: 'image/avif' },
      { url: 'https://x/a.jpg', mimeType: 'image/jpeg' },
    ] });

    expect(figure.querySelector('picture')).toBeNull();
    expect(figure.querySelector('img')?.getAttribute('src')).toBe('https://x/NEW.jpg');
  });
});
