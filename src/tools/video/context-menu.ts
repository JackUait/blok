import {
  IconChart20,
  IconCheck20,
  IconChevronLeft20,
  IconChevronRight16,
  IconClock20,
  IconLink20,
  IconPlayerLoop20,
} from '../../components/icons';
import { getElementDirection } from '../../components/utils/direction';
import { isKeyboardModality } from '../../components/utils/input-modality';
import type { I18nInstance } from '../../components/utils/tools';
import { menuWidthPx } from '../../components/utils/popover/menu-width';
import { tr } from './i18n';

export interface VideoContextMenuOptions {
  video: HTMLVideoElement;
  /** The controls overlay. It covers the picture, so its box is the picture's box. */
  overlay: HTMLElement;
  /** The card mounts here, outside the media box's clip. Must be positioned. */
  host: HTMLElement;
  i18n?: I18nInstance & { getLocale?(): string };
  formatTime(seconds: number): string;
  setLoop(next: boolean): void;
}

/** The card keeps this far inside the picture's edges. */
const EDGE = 8;
/** How long "Copied" shows before the card leaves. */
const COPIED_HOLD = 650;
/** Matches the leave animation in video.css. */
const LEAVE_MS = 130;
/** Matches the page height transition in video.css, plus a frame. */
const PAGE_MS = 220;

/**
 * The menu a read-only video shows on right-click. Statistics open as a second page
 * of the same card. Returns a detach function.
 */
export function attachVideoContextMenu({ video, overlay, host, i18n, formatTime, setLoop }: VideoContextMenuOptions): () => void {
  const t = (key: string, fallback: string, vars?: Record<string, string | number>): string => tr(i18n, `tools.video.${key}`, fallback, vars);

  const card = document.createElement('div');

  card.className = 'blok-video-controls__ctx';
  card.setAttribute('data-role', 'video-menu');
  card.setAttribute('role', 'menu');
  card.hidden = true;
  const pages = document.createElement('div');

  pages.className = 'blok-video-controls__ctx-pages';
  card.appendChild(pages);
  host.appendChild(card);

  const state: { openedAt: number; page: 'menu' | 'stats'; leaving: number; pageTimer: number; raf: number } = {
    openedAt: 0,
    page: 'menu',
    leaving: 0,
    pageTimer: 0,
    raf: 0,
  };

  const part = (tag: string, className: string, text?: string): HTMLElement => {
    const el = document.createElement(tag);

    el.className = className;
    if (text !== undefined) el.textContent = text;

    return el;
  };
  const icon = (svg: string, className = 'blok-video-controls__ctx-icon'): HTMLElement => {
    const box = part('span', className);

    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = svg;

    return box;
  };
  const row = (action: string, svg: string, text: string, role = 'menuitem'): HTMLButtonElement => {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'blok-video-controls__ctx-item';
    button.setAttribute('data-action', action);
    button.setAttribute('role', role);
    button.append(icon(svg), part('span', 'blok-video-controls__ctx-label', text));

    return button;
  };
  const divider = (): HTMLElement => {
    const line = part('div', 'blok-video-controls__ctx-divider');

    line.setAttribute('role', 'separator');

    return line;
  };

  const statRows = (): Array<[string, string]> => {
    const unavailable = t('statsUnavailable', 'Not available');
    const quality = video.getVideoPlaybackQuality?.();
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    // Buffered ahead counts only the range the playhead is in.
    const holding = Array.from({ length: video.buffered.length }, (_, i) => i)
      .find((i) => video.buffered.start(i) <= video.currentTime && video.buffered.end(i) >= video.currentTime);
    const ahead = holding === undefined ? 0 : video.buffered.end(holding) - video.currentTime;

    return [
      [t('statsLabelResolution', 'Resolution'), video.videoWidth ? `${video.videoWidth} × ${video.videoHeight}` : unavailable],
      [t('statsLabelTime', 'Time'), t('statsTimeValue', '{current} / {total} s', { current: video.currentTime.toFixed(2), total: duration.toFixed(2) })],
      [t('statsLabelSpeed', 'Speed'), `${video.playbackRate}×`],
      [t('statsLabelFrames', 'Frames'), quality ? t('statsFramesValue', '{total}, {dropped} dropped', { total: quality.totalVideoFrames, dropped: quality.droppedVideoFrames }) : unavailable],
      [t('statsLabelBuffered', 'Buffered ahead'), t('statsSecondsValue', '{seconds} s', { seconds: ahead.toFixed(1) })],
      [t('loop', 'Loop'), video.loop ? t('on', 'On') : t('off', 'Off')],
    ];
  };
  const paintStats = (): void => {
    const rows = card.querySelectorAll('.blok-video-controls__ctx-stat');

    statRows().forEach(([, value], i) => {
      const cell = rows[i]?.lastElementChild;

      if (cell && cell.textContent !== value) cell.textContent = value;
    });
  };
  const tick = (): void => {
    paintStats();
    state.raf = requestAnimationFrame(tick);
  };
  const stopTick = (): void => {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
  };

  const menuPane = (): HTMLElement[] => {
    const loop = row('ctx-loop', IconPlayerLoop20, t('loop', 'Loop'), 'menuitemcheckbox');
    const knob = part('span', 'blok-video-controls__ctx-switch');

    knob.setAttribute('aria-hidden', 'true');
    loop.appendChild(knob);
    loop.setAttribute('aria-checked', String(video.loop));
    const copy = row('copy-url', IconLink20, t('ctxCopyLink', 'Copy link'));
    const copyAt = row('copy-url-at-time', IconClock20, t('ctxCopyLinkAt', 'Copy link at {time}', { time: formatTime(state.openedAt) }));
    const stats = row('stats', IconChart20, t('ctxStats', 'Playback statistics'));

    stats.setAttribute('aria-haspopup', 'menu');
    stats.appendChild(icon(IconChevronRight16, 'blok-video-controls__ctx-chevron'));

    return [loop, divider(), copy, copyAt, divider(), stats];
  };
  const statsPane = (): HTMLElement[] => {
    const back = row('stats-back', IconChevronLeft20, t('ctxStats', 'Playback statistics'));

    back.setAttribute('aria-label', t('back', 'Back'));
    const list = part('div', 'blok-video-controls__ctx-stats');

    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', t('ctxStats', 'Playback statistics'));
    list.append(...statRows().map(([name, value]) => {
      const line = part('div', 'blok-video-controls__ctx-stat');

      line.append(part('span', 'blok-video-controls__ctx-stat-name', name), part('span', 'blok-video-controls__ctx-stat-value', value));

      return line;
    }));

    return [back, divider(), list];
  };

  const items = (): HTMLElement[] => [...card.querySelectorAll<HTMLElement>('.blok-video-controls__ctx-item')];
  const focusFirstForKeyboard = (): void => {
    if (isKeyboardModality()) items()[0]?.focus();
  };

  /** Swaps the page. With a direction, the card's height follows and the new page slides in. */
  const render = (direction?: 'forward' | 'back'): void => {
    const before = pages.offsetHeight;
    const pane = part('div', 'blok-video-controls__ctx-pane');

    pane.append(...(state.page === 'menu' ? menuPane() : statsPane()));
    pages.replaceChildren(pane);
    stopTick();
    if (state.page === 'stats') state.raf = requestAnimationFrame(tick);
    if (direction === undefined) return;
    pane.setAttribute('data-enter', direction);
    window.clearTimeout(state.pageTimer);
    pages.style.height = `${before}px`;
    // Reading layout here lets the height transition start from the old page.
    pages.getBoundingClientRect();
    pages.style.height = `${pane.offsetHeight}px`;
    state.pageTimer = window.setTimeout(() => { pages.style.removeProperty('height'); }, PAGE_MS);
  };

  const place = (clientX: number, clientY: number): void => {
    const picture = overlay.getBoundingClientRect();
    const frame = host.getBoundingClientRect();
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const x = clientX - picture.left;
    const y = clientY - picture.top;
    // The card opens toward the reading direction's end, and flips when it would leave the picture.
    const rtl = getElementDirection(host) === 'rtl';
    const toStart = rtl ? x - width >= EDGE : x + width > picture.width - EDGE;
    const up = y + height > picture.height - EDGE;
    const left = Math.max(EDGE, toStart ? x - width : x);
    const top = Math.max(EDGE, up ? y - height : y);

    card.style.setProperty('--blok-ctx-x', `${left + picture.left - frame.left}px`);
    card.style.setProperty('--blok-ctx-y', `${top + picture.top - frame.top}px`);
    card.style.transformOrigin = `${toStart ? '100%' : '0'} ${up ? '100%' : '0'}`;
  };

  const close = (soft: boolean): void => {
    document.removeEventListener('mousedown', onOutside);
    document.removeEventListener('keydown', onKeydown);
    stopTick();
    window.clearTimeout(state.leaving);
    if (!soft) {
      card.hidden = true;
      card.removeAttribute('data-leaving');

      return;
    }
    card.setAttribute('data-leaving', '');
    state.leaving = window.setTimeout(() => {
      card.hidden = true;
      card.removeAttribute('data-leaving');
    }, LEAVE_MS);
  };
  function onOutside(event: MouseEvent): void {
    if (!card.contains(event.target instanceof Node ? event.target : null)) close(false);
  }
  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      close(true);

      return;
    }
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    const step = steps[event.key];

    if (step === undefined) return;
    event.preventDefault();
    const list = items();
    const at = list.findIndex((el) => el === document.activeElement);

    if (at === -1) {
      // With nothing focused, Down starts at the top and Up at the bottom.
      list[step > 0 ? 0 : list.length - 1]?.focus();

      return;
    }
    list[(at + step + list.length) % list.length]?.focus();
  }

  const copied = (button: HTMLElement): void => {
    const lead = button.querySelector('.blok-video-controls__ctx-icon');
    const text = button.querySelector('.blok-video-controls__ctx-label');

    if (lead) lead.innerHTML = IconCheck20;
    if (text) text.textContent = t('ctxCopied', 'Copied');
    window.clearTimeout(state.leaving);
    state.leaving = window.setTimeout(() => close(true), COPIED_HOLD);
  };
  const writeClipboard = (value: string): void => {
    void navigator.clipboard?.writeText?.(value)?.catch?.(() => undefined);
  };

  const onClick = (event: MouseEvent): void => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action]') : null;

    if (!button || !card.contains(button)) return;
    switch (button.getAttribute('data-action') ?? '') {
      case 'ctx-loop':
        setLoop(!video.loop);
        button.setAttribute('aria-checked', String(video.loop));
        break;
      case 'copy-url':
        writeClipboard(video.currentSrc);
        copied(button);
        break;
      case 'copy-url-at-time':
        writeClipboard(`${video.currentSrc.split('#', 1)[0]}#t=${state.openedAt}`);
        copied(button);
        break;
      case 'stats':
        state.page = 'stats';
        render('forward');
        focusFirstForKeyboard();
        break;
      case 'stats-back':
        state.page = 'menu';
        render('back');
        focusFirstForKeyboard();
        break;
      default:
        break;
    }
  };
  card.addEventListener('click', onClick);
  const onTimeUpdate = (): void => {
    if (!card.hidden && state.page === 'stats') paintStats();
  };

  video.addEventListener('timeupdate', onTimeUpdate);

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    close(false);
    state.openedAt = Math.floor(Number.isFinite(video.currentTime) ? video.currentTime : 0);
    state.page = 'menu';
    window.clearTimeout(state.pageTimer);
    pages.style.removeProperty('height');
    render();
    card.style.width = menuWidthPx('video-context-menu', i18n?.getLocale?.());
    card.hidden = false;
    place(event.clientX, event.clientY);
    // Restart the enter animation on every open.
    card.removeAttribute('data-open');
    card.getBoundingClientRect();
    card.setAttribute('data-open', '');
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKeydown);
    focusFirstForKeyboard();
  };

  video.addEventListener('contextmenu', onContextMenu);
  overlay.addEventListener('contextmenu', onContextMenu);

  return (): void => {
    close(false);
    window.clearTimeout(state.pageTimer);
    video.removeEventListener('contextmenu', onContextMenu);
    overlay.removeEventListener('contextmenu', onContextMenu);
    video.removeEventListener('timeupdate', onTimeUpdate);
    card.removeEventListener('click', onClick);
    card.remove();
  };
}
