import styles from '../../styles/main.css?inline';
import { withHighlightFallback } from './highlight-inheritance';
import { mountStyles } from './lazy-styles';

/**
 * The canonical Tailwind cascade-layer order. Blok's sheet is prepended as the
 * first <style> in <head>, so it is what first registers the `utilities` layer.
 * Without this, a host Tailwind app's later `@layer theme, base, components,
 * utilities;` would put `base` after `utilities`, and its preflight resets would
 * beat Blok's utility classes.
 */
const LAYER_ORDER = '@layer properties;\n@layer theme, base, components, utilities;\n';

/**
 * Puts Blok's stylesheet on the page once. The editor calls it on mount; the
 * standalone Breadcrumbs call it too, for a page with no editor on it.
 * @param nonce - CSP nonce for the <style> tag
 */
export const ensureBlokStyles = (nonce?: string): void => {
  if (document.getElementById('blok-styles') !== null) {
    return;
  }
  mountStyles(LAYER_ORDER + withHighlightFallback(styles.toString(), nonce), nonce);
};
