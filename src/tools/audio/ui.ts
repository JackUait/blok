import type { AudioData } from '../../../types/tools/audio';
import { IconImage20, IconUpload16 } from '../../components/icons';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { createInkBurst } from './error-scenes/ink-burst';
import { pickErrorScene, type ErrorSceneName } from './error-scenes/pick';
import { createPulledPlug } from './error-scenes/pulled-plug';
import { createSand } from './error-scenes/sand';
import { createShattered } from './error-scenes/shattered';
import { mountErrorStage } from './error-scenes/stage';
import type { ErrorScene, SceneFactory } from './error-scenes/types';
import { createWontFit, type WontFitLabel } from './error-scenes/wont-fit';

export interface NowPlayingOptions {
  editable: boolean;
  titlePlaceholder?: string;
  artistPlaceholder?: string;
  coverChangeLabel?: string;
}

export interface NowPlayingElements {
  figure: HTMLElement;
  audio: HTMLAudioElement;
  cover: HTMLElement;
  body: HTMLElement;
  waveformMount: HTMLElement;
  title: HTMLElement;
  artist: HTMLElement;
  coverButton?: HTMLButtonElement;
  /** The no-cover ink drop's canvas. Absent when there is artwork. */
  ink?: HTMLCanvasElement;
}

function editableLine(role: string, value: string | undefined, editable: boolean, placeholder?: string): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-role', role);
  el.setAttribute('contenteditable', editable ? 'true' : 'false');
  if (editable) el.setAttribute(DATA_ATTR.draftField, '');
  if (placeholder) el.setAttribute('data-placeholder', placeholder);
  el.textContent = value ?? '';
  return el;
}

/** The cover's art: the picture, or with no picture an ink drop drawn and moved by cover-ink.ts. */
export function renderCoverArt(coverUrl: string | undefined): HTMLImageElement | HTMLCanvasElement {
  if (coverUrl) {
    const img = document.createElement('img');
    img.setAttribute('loading', 'lazy');
    img.src = coverUrl;
    img.alt = '';

    return img;
  }
  const ink = document.createElement('canvas');
  ink.className = 'blok-audio-cover__ink';
  ink.setAttribute('data-role', 'audio-cover-ink');
  ink.setAttribute('aria-hidden', 'true');

  return ink;
}

export function renderNowPlaying(data: AudioData, opts: NowPlayingOptions): NowPlayingElements {
  const figure = document.createElement('figure');
  figure.className = 'blok-audio-inner';
  figure.setAttribute('data-role', 'audio-figure');
  figure.style.margin = '0';

  // Zero-size marker pinned to the top of the card. The editor's toolbar centers
  // the +/tunes buttons on the *first line* of the anchor it's handed; anchoring
  // to this top marker (instead of the whole figure) lands those buttons flush
  // with the top of the cover art rather than a line-height below it.
  const toolbarAnchor = document.createElement('span');
  toolbarAnchor.className = 'blok-audio-toolbar-anchor';
  toolbarAnchor.setAttribute('data-role', 'audio-toolbar-anchor');
  toolbarAnchor.setAttribute('aria-hidden', 'true');

  const cover = document.createElement('div');
  cover.className = 'blok-audio-cover';
  cover.setAttribute('data-role', 'audio-cover');
  const art = renderCoverArt(data.coverUrl);
  const ink = art instanceof HTMLCanvasElement ? art : undefined;

  cover.appendChild(art);

  const coverButton = ((): HTMLButtonElement | undefined => {
    if (!opts.editable) {
      return undefined;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'blok-audio-cover__change';
    button.setAttribute('data-role', 'audio-cover-change');
    button.setAttribute('aria-label', opts.coverChangeLabel ?? 'Change cover');
    // The button opens the cover-picker dialog; the picker toggles
    // aria-expanded while it is open.
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = IconImage20;
    cover.appendChild(button);

    return button;
  })();

  const title = editableLine('audio-title', data.title, opts.editable, opts.titlePlaceholder);
  title.className = 'blok-audio-title';
  title.setAttribute(DATA_ATTR.plainText, '');
  const artist = editableLine('audio-artist', data.artist, opts.editable, opts.artistPlaceholder);
  artist.className = 'blok-audio-artist';
  artist.setAttribute(DATA_ATTR.plainText, '');

  const waveformMount = document.createElement('div');
  waveformMount.className = 'blok-audio-waveform';
  waveformMount.setAttribute('data-role', 'audio-waveform');
  // The playhead writes here while playing; each write would otherwise be a block edit.
  waveformMount.setAttribute(DATA_ATTR.mutationFree, 'true');

  const body = document.createElement('div');
  body.className = 'blok-audio-body';
  body.setAttribute('data-role', 'audio-body');
  body.append(title, artist, waveformMount);

  const audio = document.createElement('audio');
  audio.setAttribute('data-role', 'audio-media');
  // The block raises it to `metadata` once the player nears the viewport.
  audio.setAttribute('preload', 'none');
  audio.src = data.url;
  audio.tabIndex = 0;
  if (data.loop) audio.loop = true;

  figure.append(toolbarAnchor, cover, body, audio);
  return { figure, audio, cover, body, waveformMount, title, artist, coverButton, ink };
}

export interface CaptionRowOptions {
  value: string;
  placeholder: string;
  editable: boolean;
}

export function renderCaptionRow(opts: CaptionRowOptions): HTMLElement {
  const row = document.createElement('div');
  row.className = 'blok-audio-caption-row';
  row.setAttribute('data-role', 'audio-caption-row');
  // Inner wrapper carries the visible layout (padding/border) so the row itself
  // can collapse cleanly via grid-template-rows when toggled.
  const inner = document.createElement('div');
  inner.className = 'blok-audio-caption-row__inner';
  const cap = editableLine('audio-caption', opts.value, opts.editable, opts.placeholder);
  cap.className = 'blok-audio-caption';
  inner.appendChild(cap);
  row.appendChild(inner);
  return row;
}

export type ErrorService = 'google-drive' | 'onedrive';

const SCENES: Record<ErrorSceneName, SceneFactory> = {
  'shattered': createShattered,
  'ink-burst': createInkBurst,
  'sand': createSand,
  'pulled-plug': createPulledPlug,
};

export interface ErrorStateOptions {
  /** What went wrong, in a few words. */
  title: string;
  /** What to do about it. */
  detail: string;
  /** The share service the link came from, when that is why it failed. */
  service?: ErrorService;
  /** The file was over the size limit: the two lines for the record's label. */
  tooLarge?: WontFitLabel;
  replaceLabel: string;
  onReplace(): void;
  /** Offer a file picker right on the card. Omit when uploading is not allowed. */
  upload?: { label: string; accept: string; onFile(file: File): void };
}

const sceneFor = (tooLarge: WontFitLabel | undefined): { name: string; scene: ErrorScene } => {
  if (tooLarge) return { name: 'wont-fit', scene: createWontFit(tooLarge) };
  const name = pickErrorScene();

  return { name, scene: SCENES[name]() };
};

export interface ErrorState {
  element: HTMLElement;
  /** Stop the object. Call it when the card leaves the page. */
  destroy(): void;
}

/**
 * The failed player: the words and buttons on one side, and one object that
 * breaks on the other. A file over the limit always gets the record that will
 * not fit; every other failure gets one of four objects at random. Only the
 * message and buttons are read out.
 */
export function renderErrorState(opts: ErrorStateOptions): ErrorState {
  const wrap = document.createElement('div');
  wrap.className = 'blok-audio-error-state';
  wrap.setAttribute('data-role', 'audio-error');
  if (opts.service) wrap.setAttribute('data-reason', opts.service);

  const { name, scene } = sceneFor(opts.tooLarge);

  wrap.setAttribute('data-scene', name);

  const canvas = document.createElement('canvas');
  canvas.className = 'blok-audio-error-state__scene';
  canvas.setAttribute('data-role', 'audio-error-scene');
  canvas.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'blok-audio-error-state__body';

  const title = document.createElement('p');
  title.className = 'blok-audio-error-state__title';
  title.setAttribute('data-role', 'audio-error-title');
  title.textContent = opts.title;

  const message = document.createElement('p');
  message.className = 'blok-audio-error-state__message';
  message.setAttribute('data-role', 'audio-error-message');
  message.textContent = opts.detail;

  const actions = document.createElement('div');
  actions.className = 'blok-audio-error-state__actions';

  if (opts.upload) {
    const { label, accept, onFile } = opts.upload;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) onFile(file);
    });
    const upload = document.createElement('button');
    upload.type = 'button';
    upload.className = 'blok-audio-error-state__upload';
    upload.setAttribute('data-action', 'upload');
    upload.innerHTML = IconUpload16;
    upload.append(label);
    upload.addEventListener('click', () => input.click());
    actions.append(upload, input);
  }

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'blok-audio-retry';
  retry.setAttribute('data-action', 'replace');
  retry.textContent = opts.replaceLabel;
  retry.addEventListener('click', () => opts.onReplace());
  actions.append(retry);

  body.append(title, message, actions);
  wrap.append(canvas, body);

  return { element: wrap, destroy: mountErrorStage(canvas, wrap, scene).destroy };
}
