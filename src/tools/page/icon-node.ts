import { IconPage20, IconPageEmpty20 } from '../../components/icons';
import { createLazyImage } from '../../components/utils/near-viewport';
import { safeImageSrc } from '../../components/utils/sanitize-url';
import type { PageIcon } from './types';

/**
 * The sheet's ink box on the 20 canvas: FILE_FRAME_20 plus half its 1.25 line. The icon README's
 * one size exception (USER, 2026-12-16): page rows, page links and mentions frame the drawing on
 * this box, so the sheet fills its svg the way Notion's fitToViewBox page icon does.
 */
const SHEET_INK_BOX = '3.875 2.375 12.25 15.25';

/** The mark the icon classes size the fitted sheet by; every other glyph keeps its true size. */
export const PAGE_SHEET_ATTR = 'data-blok-page-sheet';

const fitToSheet = (svg: string): string => svg.replace('width="20" height="20" viewBox="0 0 20 20"', `${PAGE_SHEET_ATTR}="" viewBox="${SHEET_INK_BOX}"`);

/** Notion's default page icon: the bare sheet for a page with no content, the lined sheet otherwise. */
export const pageGlyph = (empty: boolean | undefined): string => fitToSheet(empty === true ? IconPageEmpty20 : IconPage20);

/**
 * The icon's content: an emoji, a safe image, or the glyph (the page glyph by default).
 * `lazy` is for an icon in the document, which may be far below the screen.
 */
export const pageIconNode = (icon: PageIcon | undefined, fallback: string = IconPage20, { lazy = false }: { lazy?: boolean } = {}): Node => {
  if (icon?.type === 'emoji') {
    return document.createTextNode(icon.value);
  }

  const src = icon?.type === 'image' ? safeImageSrc(icon.url) : null;

  if (src !== null) {
    const img = lazy ? createLazyImage(src) : document.createElement('img');

    if (!lazy) img.src = src;
    img.alt = '';

    return img;
  }

  const glyph = document.createElement('template');

  // A trusted constant from the icon module, not user input.
  glyph.innerHTML = fallback;

  return glyph.content;
};
