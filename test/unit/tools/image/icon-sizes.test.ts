/**
 * Each icon of the image tool is the drawing made for the size it is shown at:
 * the 16 drawing at 16 px, the 20 drawing at 20 and 24 px. The sizes themselves
 * are pinned in test/unit/styles/media-icon-sizes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdjustPanel } from '../../../../src/tools/image/darkroom/adjust-panel';
import { createDial } from '../../../../src/tools/image/darkroom/dial';
import { createMarkupPanel, DEFAULT_MARKUP_STATE } from '../../../../src/tools/image/darkroom/markup-panel';
import { renderErrorState } from '../../../../src/tools/image/error-state';
import { openLightbox, renderOverlay } from '../../../../src/tools/image/ui';
import { renderUploadingState } from '../../../../src/tools/image/uploading-state';
import { renderMediaEmptyState } from '../../../../src/components/utils/media-empty-state';

const noop = (): void => undefined;

/** The canvas of every icon under `root` that matches `selector`. */
const canvases = (root: ParentNode, selector = 'svg'): (string | null)[] =>
  [...root.querySelectorAll(selector)].map((svg) => svg.getAttribute('viewBox'));

const SMALL = '0 0 16 16';
const FULL = '0 0 20 20';

describe('image tool — the drawing fits the size', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('draws every toolbar button from the 16 set', () => {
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
    const found = canvases(overlay);

    expect(found.length).toBeGreaterThanOrEqual(10);
    expect(new Set(found)).toEqual(new Set([SMALL]));
  });

  it('draws every lightbox button from the 16 set', () => {
    const close = openLightbox({ url: 'https://x/y.png' });
    const found = canvases(document.body, '.blok-image-lightbox__btn svg');

    expect(found.length).toBeGreaterThanOrEqual(5);
    expect(new Set(found)).toEqual(new Set([SMALL]));
    close();
  });

  it('draws the upload card: a 16 cancel cross, a 20 picture tile', () => {
    const card = renderUploadingState({ fileName: 'photo.png', onCancel: noop });

    expect(canvases(card, '.blok-image-uploading__cancel svg')).toEqual([SMALL]);
    expect(canvases(card, '.blok-image-uploading__tile svg')).toEqual([FULL]);
  });

  it('draws the error tile from the 20 set, which is shown at 24 px', () => {
    for (const variant of ['broken', 'upload'] as const) {
      const found = canvases(renderErrorState({ variant, onSwap: noop }), '.blok-image-error__icon svg');

      expect(found.length).toBeGreaterThanOrEqual(1);
      expect(new Set(found)).toEqual(new Set([FULL]));
    }
  });

  it('draws the dial reset cross from the 16 set', () => {
    const dial = createDial({ min: -45, max: 45, value: 0, label: 'Straighten', valueText: String, onInput: noop, onCommit: noop, resetLabel: 'Reset' });

    expect(canvases(dial.box, '.blok-darkroom__dial-reset svg')).toEqual([SMALL]);
    dial.destroy();
  });

  it('draws the adjust reset crosses from the 16 set', () => {
    const panel = createAdjustPanel({ value: { brightness: 0, contrast: 0, saturation: 0 }, onInput: noop, onCommit: noop });

    expect(canvases(panel.el, '.blok-darkroom__adjust-reset svg')).toEqual([SMALL, SMALL, SMALL]);
    panel.destroy();
  });

  it('draws the colour swatch ticks from the 16 set', () => {
    const panel = createMarkupPanel({ state: DEFAULT_MARKUP_STATE, onChange: noop, onDelete: noop, onClear: noop });
    const found = canvases(panel.el, '.blok-darkroom__markup-swatch svg');

    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(new Set(found)).toEqual(new Set([SMALL]));
    panel.destroy();
  });
});

describe('media empty state — the drawing fits the size', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('draws its buttons and the link field from the 16 set', () => {
    const state = renderMediaEmptyState({
      acceptTypes: ['video/mp4'],
      labels: {
        add: 'Add a video',
        hint: 'Drag a video here, choose one, or paste a link.',
        hintUpload: 'Drag a video here or choose one.',
        hintLink: 'Paste a link to it below.',
        dropAnywhere: 'Let go anywhere in this block.',
        cancelLink: 'Cancel',
        embed: 'From a link',
        chooseFile: 'Choose file',
        dropToUpload: 'Drop to add',
        urlPlaceholder: 'Paste a video URL…',
        urlAria: 'Video URL',
        submit: 'Add',
      },
      onFile: noop,
      onUrl: noop,
    });

    for (const part of ['choose-icon', 'from-link-icon', 'embed-icon', 'embed-cancel']) {
      expect(canvases(state, `.blok-media-empty__${part} svg`)).toEqual([SMALL]);
    }
  });
});
