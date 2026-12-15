import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';

const BLEED_START = '--_blok-image-bleed-start';
const BLEED_END = '--_blok-image-bleed-end';
/** Notion keeps a full-width picture 8px in from the page's edges. */
const PAGE_INSET_PX = 8;

/** Notion's crop for a picture as wide as the page, and its limits. */
export const FULL_WIDTH_HEIGHT_PX = 320;
export const FULL_WIDTH_MIN_HEIGHT_PX = 36;
export const FULL_WIDTH_MAX_HEIGHT_PX = 930;

/** Marks a figure as full width (image.css draws it) and sets its crop height. */
export const showFullWidth = (figure: HTMLElement, on: boolean, height: number | undefined): void => {
  figure.toggleAttribute('data-full-width', on);
  if (on) {
    figure.style.setProperty('--blok-image-crop-height', `${height ?? FULL_WIDTH_HEIGHT_PX}px`);
  } else {
    figure.style.removeProperty('--blok-image-crop-height');
  }
};

/** The editor a top-level block sits in; null inside another block, which clips it. */
const editorOf = (root: HTMLElement): HTMLElement | null => {
  const editor = root.closest(`[${DATA_ATTR.element}]`)?.parentElement ?? null;

  return editor instanceof HTMLElement && editor.hasAttribute(DATA_ATTR.redactor) ? editor : null;
};

/** How far a full-width picture reaches past the tool root's content box, on each inline side. */
const reach = (root: HTMLElement): { start: number; end: number } | null => {
  const editor = editorOf(root);

  if (editor === null) {
    return null;
  }
  const style = getComputedStyle(root);
  const box = root.getBoundingClientRect();
  const page = editor.getBoundingClientRect();
  const left = box.left + (parseFloat(style.paddingLeft) || 0) - page.left - PAGE_INSET_PX;
  const right = page.right - box.right + (parseFloat(style.paddingRight) || 0) - PAGE_INSET_PX;
  const [start, end] = getElementDirection(root) === 'rtl' ? [right, left] : [left, right];

  return { start: Math.max(0, start), end: Math.max(0, end) };
};

/** The width a full-width picture takes, or undefined where it cannot leave its column. */
export const pageWidthPx = (root: HTMLElement): number | undefined => {
  const sides = reach(root);
  const style = getComputedStyle(root);
  const column = root.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);

  return sides === null ? undefined : column + sides.start + sides.end;
};

/**
 * Keeps the reach of a top-level image up to date (image.css reads the vars).
 * Writes go on the block's content element: a write inside the tool root counts
 * as a change to the document, and one on its ancestor does not.
 *
 * @param root - the image tool root
 * @returns stops watching and clears the writes
 */
export const watchFullWidth = (root: HTMLElement): (() => void) => {
  const written: { host: HTMLElement | null; value: string } = { host: null, value: '' };
  const watched = new Set<Element>([root]);

  const measure = (): void => {
    const host = root.parentElement;

    if (host === null || !host.hasAttribute(DATA_ATTR.elementContent)) {
      return;
    }
    const editor = editorOf(root);

    // The root is drawn before it is placed, so the editor is only known later.
    if (editor !== null && !watched.has(editor)) {
      watched.add(editor);
      observer.observe(editor);
    }
    const sides = reach(root) ?? { start: 0, end: 0 };
    const value = `${Math.round(sides.start)}px ${Math.round(sides.end)}px`;

    if (written.host === host && written.value === value) {
      return;
    }
    written.host = host;
    written.value = value;
    host.style.setProperty(BLEED_START, `${Math.round(sides.start)}px`);
    host.style.setProperty(BLEED_END, `${Math.round(sides.end)}px`);
  };

  if (typeof ResizeObserver === 'undefined') {
    return () => undefined;
  }
  const observer = new ResizeObserver(measure);

  observer.observe(root);
  measure();

  return () => {
    observer.disconnect();
    written.host?.style.removeProperty(BLEED_START);
    written.host?.style.removeProperty(BLEED_END);
  };
};
