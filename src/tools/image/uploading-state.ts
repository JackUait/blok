import { IconCross16, IconImage20 } from '../../components/icons';
import type { I18nInstance } from '../../components/utils/tools';
import { tr } from './i18n';
import { makePreview, setPreviewProgress, type MediaPreviewKind } from '../../components/utils/media-empty-preview';

export interface UploadingStateOptions {
  fileName: string | null;
  sizeLabel?: string;
  statusLabel?: string;
  /** Name of the cancel button. Defaults to the image tool's. */
  cancelLabel?: string;
  /** Name of the progress bar. Defaults to the image tool's. */
  progressLabel?: string;
  onCancel?(): void;
  i18n?: I18nInstance;
  /** Draws the block preview, filled by the upload, instead of the icon tile. */
  preview?: MediaPreviewKind;
}

export interface UploadingStateElement extends HTMLElement {
  setProgress(percent: number, sizeLabel?: string): void;
}

function clamp(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  if (percent < 0) return 0;
  if (percent > 100) return 100;
  return percent;
}

export function renderUploadingState(opts: UploadingStateOptions): UploadingStateElement {
  const root = document.createElement('div') as unknown as UploadingStateElement;
  root.className = 'blok-image-uploading';
  root.setAttribute('data-role', 'uploading');

  const card = document.createElement('div');
  card.className = 'blok-image-uploading__card';

  const header = document.createElement('div');
  header.className = 'blok-image-uploading__header';

  const label = document.createElement('span');
  label.className = 'blok-image-uploading__label';
  label.textContent = opts.statusLabel ?? tr(opts.i18n, 'tools.image.uploadingLabel');

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'blok-image-uploading__cancel';
  cancel.setAttribute('data-action', 'cancel');
  cancel.setAttribute('aria-label', opts.cancelLabel ?? tr(opts.i18n, 'tools.image.cancelUpload'));
  cancel.innerHTML = IconCross16;
  cancel.addEventListener('click', () => {
    opts.onCancel?.();
  });

  header.appendChild(label);
  if (opts.fileName !== null) {
    const name = document.createElement('span');
    name.className = 'blok-image-uploading__filename';
    name.setAttribute('data-role', 'filename');
    name.textContent = opts.fileName;
    name.title = opts.fileName;
    header.appendChild(name);
  } else {
    header.classList.add('blok-image-uploading__header--status-only');
  }
  header.appendChild(cancel);

  const panel = document.createElement('div');
  panel.className = 'blok-image-uploading__panel';

  const tile = opts.preview ? makePreview(opts.preview) : document.createElement('span');
  if (opts.preview) {
    card.setAttribute('data-preview', opts.preview);
    setPreviewProgress(tile, 0);
  } else {
    tile.className = 'blok-image-uploading__tile';
    tile.setAttribute('aria-hidden', 'true');
    tile.innerHTML = IconImage20;
  }

  const content = document.createElement('div');
  content.className = 'blok-image-uploading__content';

  const sub = document.createElement('div');
  sub.className = 'blok-image-uploading__sub';

  const pct = document.createElement('span');
  pct.className = 'blok-image-uploading__pct';
  pct.setAttribute('data-role', 'pct');
  pct.textContent = '0%';

  const sep = document.createElement('span');
  sep.className = 'blok-image-uploading__sep';
  sep.setAttribute('aria-hidden', 'true');
  sep.textContent = '·';

  const size = document.createElement('span');
  size.className = 'blok-image-uploading__size';
  size.setAttribute('data-role', 'size');
  size.textContent = opts.sizeLabel ?? '';

  sub.append(pct, sep, size);

  const bar = document.createElement('div');
  bar.className = 'blok-image-uploading__bar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', '0');
  bar.setAttribute('aria-label', opts.progressLabel ?? tr(opts.i18n, 'tools.image.uploadProgress'));

  const fill = document.createElement('div');
  fill.className = 'blok-image-uploading__bar-fill';
  fill.setAttribute('data-role', 'fill');
  fill.style.width = '0%';
  bar.appendChild(fill);

  content.append(sub, bar);
  panel.append(tile, content);
  card.append(header, panel);
  root.append(card);

  root.setProgress = (percent: number, sizeLabel?: string): void => {
    const value = clamp(percent);
    fill.style.width = `${value}%`;
    pct.textContent = `${Math.round(value)}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(value)));
    if (opts.preview) setPreviewProgress(tile, value);
    if (sizeLabel !== undefined) {
      size.textContent = sizeLabel;
    }
  };

  return root;
}
