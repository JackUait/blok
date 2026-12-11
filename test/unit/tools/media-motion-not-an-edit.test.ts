import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MutationHandler } from '../../../src/components/block/mutation-handler';
import { buildCardObject } from '../../../src/tools/file/card/card-objects';
import { createSprings, stepSprings } from '../../../src/tools/file/card/card-physics';
import { attachControls as attachAudioControls } from '../../../src/tools/audio/controls';
import { attachWaveform } from '../../../src/tools/audio/waveform';
import { renderNowPlaying } from '../../../src/tools/audio/ui';
import { attachControls as attachVideoControls } from '../../../src/tools/video/controls';

/**
 * Frame-by-frame motion inside a media block (a card's springs, a playhead)
 * must not reach the block as an edit: each one would run save, the document
 * sync, onChange and every 'block changed' listener once per frame.
 */
const recordsOf = (root: HTMLElement, act: () => void): MutationRecord[] => {
  const observer = new MutationObserver(() => undefined);

  observer.observe(root, { subtree: true, attributes: true, childList: true, characterData: true });
  act();
  const records = observer.takeRecords();

  observer.disconnect();

  return records;
};

const isEdit = (root: HTMLElement, records: MutationRecord[]): boolean =>
  new MutationHandler(() => root, null, () => undefined).handleMutation(records).shouldFireUpdate;

const setProp = (el: HTMLElement, key: string, value: unknown): void => {
  Object.defineProperty(el, key, { value, configurable: true, writable: true });
};

describe('media motion is not a block edit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('a file card object moving on its springs', () => {
    const root = document.createElement('div');
    const card = document.createElement('div');
    const built = buildCardObject({ kind: 'text', text: 'hello' });

    card.appendChild(built.stage);
    root.appendChild(card);
    document.body.appendChild(root);
    const springs = createSprings({ stage: built.stage, top: built.top, unders: built.unders, fx: 'text', enterFrom: 46 });

    springs.hover = true;
    const records = recordsOf(root, () => stepSprings(springs, 0.016));

    expect(isEdit(root, records)).toBe(false);
    expect(records.length).toBeGreaterThan(0);
  });

  it('the audio seek bar and time following playback', () => {
    const media = document.createElement('audio');

    setProp(media, 'duration', 200);
    const root = document.createElement('div');
    const figure = document.createElement('figure');
    const controls = attachAudioControls({ media, figure, data: { url: 'u' } });

    figure.appendChild(controls.element);
    root.appendChild(figure);
    document.body.appendChild(root);
    setProp(media, 'currentTime', 100);
    const records = recordsOf(root, () => media.dispatchEvent(new Event('timeupdate')));

    expect(isEdit(root, records)).toBe(false);
    expect(records.length).toBeGreaterThan(0);
    controls.destroy();
  });

  it('the audio waveform following playback', () => {
    const { figure, audio, waveformMount } = renderNowPlaying({ url: 'u' }, { editable: true });
    const root = document.createElement('div');

    setProp(audio, 'duration', 200);
    root.appendChild(figure);
    document.body.appendChild(root);
    const waveform = attachWaveform({ mount: waveformMount, media: audio, peaks: [0.2, 0.5, 0.8] });

    setProp(audio, 'currentTime', 50);
    const records = recordsOf(root, () => audio.dispatchEvent(new Event('timeupdate')));

    expect(isEdit(root, records)).toBe(false);
    expect(records.length).toBeGreaterThan(0);
    waveform.destroy();
  });

  it('the video seek bar and time following playback', () => {
    const root = document.createElement('div');
    const figure = document.createElement('figure');
    const video = document.createElement('video');

    setProp(video, 'play', vi.fn().mockResolvedValue(undefined));
    setProp(video, 'pause', vi.fn());
    setProp(video, 'duration', 120);
    figure.appendChild(video);
    root.appendChild(figure);
    document.body.appendChild(root);
    const controls = attachVideoControls({ video, figure });

    figure.appendChild(controls.element);
    video.dispatchEvent(new Event('loadedmetadata'));
    setProp(video, 'currentTime', 60);
    const records = recordsOf(root, () => video.dispatchEvent(new Event('timeupdate')));

    expect(isEdit(root, records)).toBe(false);
    expect(records.length).toBeGreaterThan(0);
    controls.destroy();
  });
});
