import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';
import { FULLSCREEN_ATTR } from './table-fullscreen';

const BLEED_START = '--_blok-table-bleed-start';
const BLEED_END = '--_blok-table-bleed-end';
/** tables.css drops a spanning table's edge fades: Notion has none there. */
const BLEED_ATTR = 'data-blok-table-bleed';

/**
 * Registers the vars (see tables.css) from here rather than with `@property`:
 * the generated view.css keeps every `@property`, and the view has no use for these.
 */
const registration = { done: false };

const registerBleedProperties = (): void => {
  const properties: Array<[string, boolean]> = [[BLEED_START, true], [BLEED_END, true], ['--_blok-table-hang', false], ['--_blok-table-end-room', false]];

  if (registration.done || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') {
    return;
  }
  registration.done = true;
  properties.forEach(([name, inherits]) => {
    try {
      CSS.registerProperty({ name, syntax: '<length>', inherits, initialValue: '0px' });
    } catch {
      // Already registered: another table or another Blok bundle on the page did it.
    }
  });
};

/**
 * Whether the table spans the editor, so nothing past its scroller is on screen.
 *
 * @param wrapper - The table root
 */
export const isTableBleeding = (wrapper: HTMLElement): boolean =>
  wrapper.parentElement?.hasAttribute(BLEED_ATTR) === true;

/** Layout x of an element's border box, from offsets: the full-screen transforms do not skew it. */
const layoutLeft = (el: HTMLElement): number => {
  const parent = el.offsetParent;

  return el.offsetLeft + (parent instanceof HTMLElement ? parent.clientLeft + layoutLeft(parent) : 0);
};

/**
 * Lets a top-level table's scroller span the whole editor (tables.css reads the vars).
 * Measures how far the editor runs past the wrapper's content box on each inline side.
 * A table inside another block gets 0: that block clips it anyway.
 *
 * Writes go on the block's content element, not on the table: a write inside the
 * tool root counts as a change to the document, and one on its ancestor does not.
 *
 * @param wrapper - The table root, the scroller's parent
 * @returns stops watching and clears the writes
 */
export const watchTableBleed = (wrapper: HTMLElement): (() => void) => {
  registerBleedProperties();
  const watched = new Set<Element>([wrapper]);
  const written = { host: null as HTMLElement | null, start: '', end: '' };

  const write = (host: HTMLElement, start: number, end: number): void => {
    const startPx = `${Math.max(0, Math.round(start))}px`;
    const endPx = `${Math.max(0, Math.round(end))}px`;

    if (written.host === host && written.start === startPx && written.end === endPx) {
      return;
    }
    written.host = host;
    written.start = startPx;
    written.end = endPx;
    host.toggleAttribute(BLEED_ATTR, startPx !== '0px' || endPx !== '0px');
    host.style.setProperty(BLEED_START, startPx);
    host.style.setProperty(BLEED_END, endPx);
  };

  const measure = (): void => {
    const host = wrapper.parentElement;

    // Full screen zeroes the bleed in tables.css.
    if (host === null || !host.hasAttribute(DATA_ATTR.elementContent) || host.hasAttribute(FULLSCREEN_ATTR)) {
      return;
    }

    const editor = host.closest(`[${DATA_ATTR.element}]`)?.parentElement ?? null;

    if (!(editor instanceof HTMLElement) || !editor.hasAttribute(DATA_ATTR.redactor)) {
      write(host, 0, 0);

      return;
    }

    if (!watched.has(editor)) {
      watched.add(editor);
      observer.observe(editor);
    }

    const style = getComputedStyle(wrapper);
    const editorLeft = layoutLeft(editor);
    const contentLeft = layoutLeft(wrapper) + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const contentRight = layoutLeft(wrapper) + wrapper.offsetWidth - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    const left = contentLeft - editorLeft;
    const right = editorLeft + editor.offsetWidth - contentRight;

    if (getElementDirection(wrapper) === 'rtl') {
      write(host, right, left);
    } else {
      write(host, left, right);
    }
  };

  const observer = new ResizeObserver(measure);

  observer.observe(wrapper);

  return () => {
    observer.disconnect();
    if (written.host !== null) {
      written.host.removeAttribute(BLEED_ATTR);
      written.host.style.removeProperty(BLEED_START);
      written.host.style.removeProperty(BLEED_END);
    }
  };
};
