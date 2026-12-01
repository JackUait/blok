/**
 * Each icon of the audio player is the drawing made for the size it is shown
 * at: the 16 drawing at 16 px, the 20 drawing at 20 and 24 px. The sizes
 * themselves are pinned in test/unit/styles/media-icon-sizes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachControls } from '../../../../src/tools/audio/controls';
import { renderErrorState } from '../../../../src/tools/audio/ui';

const SMALL = '0 0 16 16';
const FULL = '0 0 20 20';

const canvases = (root: ParentNode, selector: string): (string | null)[] =>
  [...root.querySelectorAll(selector)].map((svg) => svg.getAttribute('viewBox'));

const mount = (): { media: HTMLAudioElement; element: HTMLElement; destroy(): void } => {
  const media = document.createElement('audio');

  Object.defineProperty(media, 'duration', { value: 200, configurable: true });
  media.play = vi.fn().mockResolvedValue(undefined);
  media.pause = vi.fn();
  const figure = document.createElement('figure');
  const { element, destroy } = attachControls({ media, figure, data: { url: 'u' } });

  figure.appendChild(element);
  document.body.appendChild(figure);

  return { media, element, destroy };
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('audio player — the drawing fits the size', () => {
  it('draws mute, speed and loop from the 16 set', () => {
    const h = mount();

    for (const role of ['audio-mute', 'audio-speed', 'audio-loop']) {
      expect(canvases(h.element, `button[data-role="${role}"] svg`)).toEqual([SMALL]);
    }
    h.destroy();
  });

  it('keeps the mute button on the 16 set when the volume changes', () => {
    const h = mount();

    h.media.muted = true;
    h.media.dispatchEvent(new Event('volumechange'));

    expect(canvases(h.element, 'button[data-role="audio-mute"] svg')).toEqual([SMALL]);
    h.destroy();
  });

  it('draws the play button from the 20 set, playing or paused', () => {
    const h = mount();

    expect(canvases(h.element, 'button[data-role="audio-play"] svg')).toEqual([FULL]);
    h.media.dispatchEvent(new Event('play'));
    expect(canvases(h.element, 'button[data-role="audio-play"] svg')).toEqual([FULL]);
    h.destroy();
  });

  it('draws the speed steppers from the 20 set', () => {
    const h = mount();

    expect(canvases(h.element, '.blok-audio-controls__speed-step svg')).toEqual([FULL, FULL]);
    h.destroy();
  });
});

describe('audio error card — the drawing fits the size', () => {
  it('draws the upload button icon from the 16 set', () => {
    const state = renderErrorState({
      title: 'Gone',
      detail: 'Upload it again.',
      replaceLabel: 'Replace',
      onReplace: () => undefined,
      upload: { label: 'Upload', accept: 'audio/*', onFile: () => undefined },
    });

    expect(canvases(state.element, '.blok-audio-error-state__upload svg')).toEqual([SMALL]);
    state.destroy();
  });
});
