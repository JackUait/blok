import { delayTogether } from './delay-together';
import { prefersReducedMotion } from './reduced-motion';

/**
 * A flash is the selection plate shown for a moment on a block that is not
 * selected. main.css draws it with the plate's own `::after` rule, so it keeps
 * whatever box, corner and colour the plate has.
 */
export const FLASH_ATTR = 'data-blok-flash';

/** 750ms on (the fade in runs inside it), then the 200ms fade out. Keep in step with `blok-flash` in keyframes.css. */
export const FLASH_MS = 950;

/** Reduced motion: no fades, just the plate for 750ms. */
export const FLASH_REDUCED_MS = 750;

const afterFlash = delayTogether(FLASH_MS);
const afterReducedFlash = delayTogether(FLASH_REDUCED_MS);

/**
 * Show the plate on a block holder for a moment.
 * A flash that is already showing is left alone, as in Notion; restarting it would force a reflow per call.
 * @param holder - the block's holder element
 */
export function flashBlock(holder: Element): void {
  // On the content element, like the plate marks: a holder key would restyle every block inside a container.
  const target = holder.querySelector(':scope > [data-blok-element-content]') ?? holder;

  if (target.hasAttribute(FLASH_ATTR)) {
    return;
  }

  target.setAttribute(FLASH_ATTR, '');

  const later = prefersReducedMotion() ? afterReducedFlash : afterFlash;

  later(() => target.removeAttribute(FLASH_ATTR));
}
