import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { attachControls } from '../../../../src/tools/video/controls';
import { IconCheck20 } from '../../../../src/components/icons';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

interface Harness {
  figure: HTMLElement;
  video: HTMLVideoElement;
  controls: HTMLElement;
  destroy(): void;
}

const setProp = (el: HTMLElement | Navigator, key: string, value: unknown): void => {
  Object.defineProperty(el, key, { value, configurable: true, writable: true });
};

const mount = (locale?: string): Harness => {
  const figure = document.createElement('figure');
  const media = document.createElement('div');
  const video = document.createElement('video');

  setProp(video, 'play', vi.fn().mockResolvedValue(undefined));
  setProp(video, 'pause', vi.fn());
  setProp(video, 'currentSrc', 'https://media.example.com/clip.mp4');
  setProp(video, 'duration', 10);
  setProp(video, 'videoWidth', 640);
  setProp(video, 'videoHeight', 360);
  setProp(video, 'currentTime', 4.7);
  media.appendChild(video);
  figure.appendChild(media);
  document.body.appendChild(figure);
  const i18n = locale === undefined ? undefined : { t: (key: string): string => key, has: (): boolean => false, getLocale: (): string => locale };
  const { element, destroy } = attachControls({ video, figure, readOnly: true, storage: null, i18n });

  media.appendChild(element);

  return { figure, video, controls: element, destroy };
};

const card = (h: Harness): HTMLElement => {
  const el = h.figure.querySelector<HTMLElement>('[data-role="video-menu"]');

  if (!el) throw new Error('no video menu');

  return el;
};
const item = (h: Harness, action: string): HTMLElement => {
  const el = card(h).querySelector<HTMLElement>(`[data-action="${action}"]`);

  if (!el) throw new Error(`no ${action}`);

  return el;
};
const label = (el: HTMLElement): string => el.querySelector('.blok-video-controls__ctx-label')?.textContent ?? '';
const rightClick = (h: Harness): MouseEvent => {
  // A real right-click presses the pointer first, so the menu sees pointer modality.
  h.video.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 30 });

  h.video.dispatchEvent(event);

  return event;
};

describe('video context menu (read-only)', () => {
  let h: Harness;
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    localStorage.clear();
    writeText = vi.fn().mockResolvedValue(undefined);
    setProp(navigator, 'clipboard', { writeText });
    h = mount();
  });
  afterEach(() => {
    h.destroy();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens on right-click with Loop, a line, the two copy rows, a line, and statistics', () => {
    const event = rightClick(h);

    expect(event.defaultPrevented).toBe(true);
    expect(card(h).hidden).toBe(false);
    const pane = card(h).querySelector('.blok-video-controls__ctx-pane');
    const parts = [...(pane?.children ?? [])].map((el) => el.getAttribute('data-action') ?? el.getAttribute('role'));

    expect(parts).toEqual(['ctx-loop', 'separator', 'copy-url', 'copy-url-at-time', 'separator', 'stats']);
    expect(label(item(h, 'copy-url'))).toBe('Copy link');
    expect(label(item(h, 'copy-url-at-time'))).toBe('Copy link at 0:04');
    expect(label(item(h, 'stats'))).toBe('Playback statistics');
  });

  it('opens at its table width, in the editor locale', () => {
    for (const code of ['en', 'el']) {
      const h = mount(code);

      rightClick(h);

      expect(card(h).style.width).toBe(menuWidthPx('video-context-menu', code));
      h.destroy();
      h.figure.remove();
    }
    expect(menuWidthPx('video-context-menu', 'el')).not.toBe('220px');
  });

    it('mounts on the figure, outside the clipped media box', () => {
    rightClick(h);

    expect(card(h).parentElement).toBe(h.figure);
  });

  it('gives every row an icon, Loop a switch and statistics a chevron', () => {
    rightClick(h);

    for (const action of ['ctx-loop', 'copy-url', 'copy-url-at-time', 'stats']) {
      expect(item(h, action).querySelector('.blok-video-controls__ctx-icon svg')).not.toBeNull();
    }
    expect(item(h, 'ctx-loop').querySelector('.blok-video-controls__ctx-switch')).not.toBeNull();
    expect(item(h, 'stats').querySelector('.blok-video-controls__ctx-chevron svg')).not.toBeNull();
  });

  it('toggles Loop and stays open', () => {
    rightClick(h);
    item(h, 'ctx-loop').click();

    expect(h.video.loop).toBe(true);
    expect(item(h, 'ctx-loop').getAttribute('aria-checked')).toBe('true');
    vi.advanceTimersByTime(2000);
    expect(card(h).hidden).toBe(false);
  });

  it('copies the link, says Copied with a check, then closes', () => {
    rightClick(h);
    const row = item(h, 'copy-url');

    row.click();

    expect(writeText).toHaveBeenCalledWith('https://media.example.com/clip.mp4');
    expect(label(row)).toBe('Copied');
    const check = new DOMParser().parseFromString(IconCheck20, 'image/svg+xml').querySelector('path')?.getAttribute('d');

    expect(row.querySelector('.blok-video-controls__ctx-icon path')?.getAttribute('d')).toBe(check);
    vi.advanceTimersByTime(649);
    expect(card(h).hidden).toBe(false);
    vi.advanceTimersByTime(1 + 200);
    expect(card(h).hidden).toBe(true);
  });

  it('copies the link at the second the menu opened on', () => {
    rightClick(h);
    h.video.currentTime = 8.2;
    item(h, 'copy-url-at-time').click();

    expect(writeText).toHaveBeenCalledWith('https://media.example.com/clip.mp4#t=4');
  });

  it('opens statistics as a second page in the same card, not the overlay', () => {
    rightClick(h);
    item(h, 'stats').click();

    expect(card(h).hidden).toBe(false);
    expect(h.controls.querySelector<HTMLElement>('[data-role="video-stats"]')?.hidden).toBe(true);
    expect(label(item(h, 'stats-back'))).toBe('Playback statistics');
    expect(item(h, 'stats-back').getAttribute('aria-label')).toBe('Back');
    const rows = [...card(h).querySelectorAll('.blok-video-controls__ctx-stat')].map((row) => [...row.children].map((c) => c.textContent));

    expect(rows).toEqual([
      ['Resolution', '640 × 360'],
      ['Time', '4.70 / 10.00 s'],
      ['Speed', '1×'],
      ['Frames', 'Not available'],
      ['Buffered ahead', '0.0 s'],
      ['Loop', 'Off'],
    ]);
  });

  it('keeps the statistics live while the page is open', () => {
    rightClick(h);
    item(h, 'stats').click();
    h.video.currentTime = 6;
    h.video.dispatchEvent(new Event('timeupdate'));

    const time = [...card(h).querySelectorAll('.blok-video-controls__ctx-stat')][1];

    expect(time.lastElementChild?.textContent).toBe('6.00 / 10.00 s');
  });

  it('goes back to the menu, and a new right-click always starts on the menu', () => {
    rightClick(h);
    item(h, 'stats').click();
    item(h, 'stats-back').click();

    expect(card(h).querySelector('[data-action="stats-back"]')).toBeNull();
    expect(card(h).querySelector('[data-action="stats"]')).not.toBeNull();

    item(h, 'stats').click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    rightClick(h);

    expect(card(h).querySelector('[data-action="stats"]')).not.toBeNull();
  });

  it('closes at once on a press outside, and on Escape', () => {
    rightClick(h);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(card(h).hidden).toBe(true);

    rightClick(h);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    vi.advanceTimersByTime(200);

    expect(card(h).hidden).toBe(true);
  });

  it('moves focus between rows with the arrow keys, wrapping at the ends', () => {
    rightClick(h);
    item(h, 'ctx-loop').focus();
    const press = (key: string): void => { document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); };

    press('ArrowDown');
    expect(item(h, 'copy-url')).toHaveFocus();
    press('ArrowUp');
    press('ArrowUp');
    expect(item(h, 'stats')).toHaveFocus();
  });

  it('starts at the bottom when Up is pressed with no row focused', () => {
    rightClick(h);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(item(h, 'stats')).toHaveFocus();
  });

  it('does not move focus on a click', () => {
    rightClick(h);
    item(h, 'stats').click();

    expect(card(h).contains(document.activeElement)).toBe(false);
  });

  it('stops listening once the player is destroyed', () => {
    h.destroy();
    const event = rightClick(h);

    expect(event.defaultPrevented).toBe(false);
    expect(h.figure.querySelector('[data-role="video-menu"]')).toBeNull();
    h = mount();
  });
});
