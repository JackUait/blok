import { vi } from 'vitest';

/**
 * Records every address a picture gets, with its `loading` at that moment.
 * An address set before `loading="lazy"` starts at once, wherever the picture is.
 * Undone by vi.restoreAllMocks().
 */
export const watchImageSources = (): Array<{ src: string; loading: string | null }> => {
  const seen: Array<{ src: string; loading: string | null }> = [];

  vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function setSource(this: HTMLImageElement, src: string) {
    seen.push({ src, loading: this.getAttribute('loading') });
    this.setAttribute('src', src);
  });

  return seen;
};
