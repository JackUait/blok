import { IconPage20, IconPageEmpty20 } from '../../components/icons';
import { safeImageSrc } from '../../components/utils/sanitize-url';
import type { PageIcon } from './types';

/** Notion's default page icon: the bare sheet for a page with no content, the lined sheet otherwise. */
export const pageGlyph = (empty: boolean | undefined): string => (empty === true ? IconPageEmpty20 : IconPage20);

/** The icon's content: an emoji, a safe image, or the glyph (the page glyph by default). */
export const pageIconNode = (icon: PageIcon | undefined, fallback: string = IconPage20): Node => {
  if (icon?.type === 'emoji') {
    return document.createTextNode(icon.value);
  }

  const src = icon?.type === 'image' ? safeImageSrc(icon.url) : null;

  if (src !== null) {
    const img = document.createElement('img');

    img.src = src;
    img.alt = '';

    return img;
  }

  const glyph = document.createElement('template');

  // A trusted constant from the icon module, not user input.
  glyph.innerHTML = fallback;

  return glyph.content;
};
