/**
 * Icons in the media tools render at 16, 20 or 24 px only (icons README,
 * "Size-true rules"). jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (path: string): string => strip(readFileSync(resolve(__dirname, '../../../src', path), 'utf-8'));

const block = (css: string, selector: string): string | null => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|[},])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`));

  return match?.[1] ?? null;
};

const V = '[data-blok-tool="video"]';
const A = '[data-blok-tool="audio"]';
const P = "[data-blok-interface='block-preview'] [data-blok-preview";

/** [stylesheet, selector, icon size in px] */
const SIZES: [string, string, number][] = [
  ['styles/image.css', '[data-blok-tool="image"] .blok-image-toolbar button svg', 16],
  ['styles/image.css', '.blok-image-uploading__cancel svg', 16],
  ['styles/image.css', '.blok-image-uploading__tile svg', 20],
  ['styles/image.css', '.blok-image-error__icon svg', 24],
  ['styles/video.css', `${V} .blok-video-error-state__upload svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__burst svg`, 24],
  ['styles/video.css', `${V} .blok-video-controls__speed svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__seek-flash svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__btn svg`, 20],
  ['styles/video.css', `${V} .blok-video-controls__menu-icon svg`, 20],
  ['styles/video.css', `${V} .blok-video-controls__menu-chevron svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__center svg`, 24],
  ['styles/video.css', `${V} .blok-video-inner[data-tier="small"] .blok-video-controls__center svg`, 20],
  ['styles/video.css', `${V} .blok-video-inner[data-tier="tiny"] .blok-video-controls__center svg`, 20],
  ['styles/video.css', `${V} .blok-video-inner[data-capsule] .blok-video-controls__btn[data-action="gear"] svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__sheet-close svg`, 16],
  ['styles/video.css', `${V} .blok-video-controls__tile svg`, 16],
  ['styles/audio.css', `${A} .blok-audio-cover__change svg`, 20],
  ['styles/audio.css', '.blok-ink-well__veil svg', 24],
  ['styles/audio.css', `${A} .blok-audio-controls button[data-role] svg`, 16],
  ['styles/audio.css', `${A} .blok-audio-controls button[data-role="audio-play"] svg`, 20],
  ['styles/audio.css', `${A} .blok-audio-controls__speed-step svg`, 20],
  ['styles/audio.css', `${A} .blok-audio-error-state__upload svg`, 16],
  ['styles/embed.css', '[data-blok-tool="embed"] .blok-embed-toolbar a svg', 16],
  ['styles/embed.css', '.blok-embed-empty__bar-icon svg', 16],
  ['styles/embed.css', '.blok-embed-empty__readonly-glyph svg', 16],
  ['styles/embed.css', '.blok-embed-linkcard__glyph svg', 16],
  ['styles/embed.css', '.blok-embed-linkcard__action svg', 16],
  ['styles/embed.css', '.blok-embed-gate__glyph svg', 20],
  ['styles/file.css', '[data-blok-tool="file"] .blok-file-icon svg', 20],
  ['styles/file.css', '[data-blok-tool="file"] .blok-file-download svg', 20],
  ['styles/file.css', '.blok-file-preview-close svg', 20],
  ['styles/file.css', '.blok-file-preview-bar-icon svg', 16],
  ['styles/file.css', '.blok-file-preview-pill .blok-file-preview-icon-button svg', 16],
  ['styles/media-empty.css', ':is(.blok-media-empty__choose-icon, .blok-media-empty__from-link-icon) svg', 16],
  ['styles/media-empty.css', '.blok-media-empty__embed-icon svg', 16],
  ['styles/media-empty.css', '.blok-media-empty__embed-cancel svg', 16],
  ['styles/block-preview/media.css', `${P}='video'] [data-part='disc'] svg`, 24],
  ['styles/block-preview/media.css', `${P}='video'] [data-part='icon'] svg`, 16],
  ['styles/block-preview/media.css', `${P}='file'] [data-part='download'] svg`, 20],
  ['tools/image/darkroom/darkroom.css', '.blok-darkroom__btn--icon svg', 20],
  ['tools/image/darkroom/darkroom.css', '.blok-darkroom__compare-grip svg', 16],
  ['tools/image/darkroom/markup-panel.css', '.blok-darkroom__studio .blok-darkroom__markup-tool svg', 20],
  ['tools/image/darkroom/markup-panel.css', '.blok-darkroom__markup-swatch svg', 16],
];

/** A 20-unit drawing at 24 px needs this to keep a 1.25 px line (1.25 * 20 / 24). */
const LINE_AT_24 = 'stroke-width: 1.0417px';

/** [stylesheet, selector] of the rule that thins the line where the icon is 24 px. */
const THINNED: [string, string][] = [
  ['styles/image.css', '.blok-image-error__icon svg [stroke-width]'],
  ['styles/video.css', `${V} .blok-video-controls__burst svg [stroke-width]`],
  ['styles/video.css', `${V} .blok-video-controls__center svg [stroke-width]`],
  ['styles/audio.css', '.blok-ink-well__veil svg [stroke-width]'],
  ['styles/block-preview/media.css', `${P}='video'] [data-part='disc'] svg [stroke-width]`],
];

describe('media tools — icon sizes', () => {
  it.each(SIZES)('%s: %s is %d px', (file, selector, size) => {
    const body = block(read(file), selector);

    expect(body).not.toBeNull();
    expect(body).toMatch(new RegExp(`(^|[\\s;])width: ${size}px`));
    expect(body).toMatch(new RegExp(`(^|[\\s;])height: ${size}px`));
  });

  it.each(THINNED)('%s: %s keeps a 1.25 px line at 24 px', (file, selector) => {
    expect(block(read(file), selector)).toContain(LINE_AT_24);
  });

  it('the centre play goes back to the full line where it is 20 px', () => {
    const css = read('styles/video.css');

    for (const tier of ['small', 'tiny']) {
      expect(block(css, `${V} .blok-video-inner[data-tier="${tier}"] .blok-video-controls__center svg [stroke-width]`)).toContain('stroke-width: 1.25px');
    }
  });

  it('the lightbox buttons show 16 px icons', () => {
    const body = block(read('styles/image.css'), '.blok-image-lightbox__btn svg');

    expect(body).toContain('width: var(--blok-space-4)');
    expect(read('styles/colors.css')).toContain('--blok-space-4: 16px');
  });

  it('the whole picture under the broken one is the same size as it', () => {
    const body = block(read('styles/image.css'), '.blok-image-error__icon svg[data-icon="whole"]');

    expect(body).not.toBeNull();
    expect(body).not.toMatch(/(^|[\s;])(width|height):/);
    expect(read('styles/image.css')).not.toContain('stroke-width: 1.544');
  });
});
