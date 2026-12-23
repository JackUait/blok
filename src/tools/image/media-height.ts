/** The parts image.css places from the picture's height. */
const READERS = ':scope > [data-role="resize-handle"], :scope > .blok-image-alt-pill';

/**
 * The figure also holds the caption row, so figure-relative CSS would wrap the caption too.
 * The grips and the alt tag are placed from this height instead.
 * Written on those parts only: on the figure it would restyle the whole picture on every
 * frame of an eased resize step.
 */
export function syncMediaHeight(figure: HTMLElement): void {
  const media = figure.querySelector<HTMLElement>('.blok-image-crop') ?? figure.querySelector<HTMLElement>('img');
  if (!media || media.offsetHeight <= 0) return;
  const value = `${media.offsetHeight}px`;

  figure.querySelectorAll<HTMLElement>(READERS).forEach((el) => {
    if (el.style.getPropertyValue('--blok-image-media-height') !== value) el.style.setProperty('--blok-image-media-height', value);
  });
}
