import { DATA_ATTR } from '../../components/constants/data-attributes';

// Physical sides: the figure's margin is written left/right, which holds in RTL too.
const BLEED_START = '--_blok-image-bleed-left';
const BLEED_END = '--_blok-image-bleed-right';
/** Notion keeps a full-width picture 8px in from the page's edges. */
const PAGE_INSET_PX = 8;

/** Notion's crop for a picture as wide as the page, and its limits. */
export const FULL_WIDTH_HEIGHT_PX = 320;
export const FULL_WIDTH_MIN_HEIGHT_PX = 36;
export const FULL_WIDTH_MAX_HEIGHT_PX = 930;

/** Marks a figure as full width (image.css draws it) and sets its crop height. */
export const showFullWidth = (figure: HTMLElement, on: boolean, height: number | undefined): void => {
  figure.toggleAttribute('data-full-width', on);
  // renderImage zeroes the margin inline; image.css draws the full-width one.
  if (on) {
    figure.style.removeProperty('margin');
    figure.style.setProperty('--blok-image-crop-height', `${height ?? FULL_WIDTH_HEIGHT_PX}px`);
  } else {
    figure.style.setProperty('margin', '0');
    figure.style.removeProperty('--blok-image-crop-height');
  }
};

/**
 * Draws a picture dragged `over` px past its column, as Notion does on the way to
 * full width: centred on the column where the page allows, cropped like a full-width one.
 */
export const showOverColumn = (figure: HTMLElement, root: HTMLElement, over: number, height: number | undefined): void => {
  const sides = reach(root) ?? { start: 0, end: 0 };
  const left = Math.min(over / 2 + Math.max(0, over / 2 - sides.end), sides.start);
  const right = Math.min(over - left, sides.end);

  showFullWidth(figure, true, height);
  figure.style.setProperty('margin', `0 -${right}px 0 -${left}px`);
};

/** The editor a top-level block sits in; null inside another block, which clips it. */
const editorOf = (root: HTMLElement): HTMLElement | null => {
  const editor = root.closest(`[${DATA_ATTR.element}]`)?.parentElement ?? null;

  return editor instanceof HTMLElement && editor.hasAttribute(DATA_ATTR.redactor) ? editor : null;
};

/** How far a full-width picture reaches past the tool root's content box: start is the left side, end the right. */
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
  return { start: Math.max(0, left), end: Math.max(0, right) };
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
