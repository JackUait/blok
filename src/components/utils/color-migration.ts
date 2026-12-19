import { colorVarName, upgradeLegacyColorVars } from '../shared/color-presets';
import { mapToNearestPresetName } from './color-mapping';
import { isDefaultDarkBackground, isDefaultWhiteBackground } from './default-page-colors';

const PROPS = ['color', 'background-color'] as const;
type Prop = typeof PROPS[number];

const PROP_MODE: Record<Prop, 'text' | 'bg'> = {
  'color': 'text',
  'background-color': 'bg',
};

/**
 * Scan all <mark> elements inside container and replace raw hex color/background-color
 * inline style values with their corresponding CSS custom property references.
 *
 * Preset tokens saved before the color token rename (`var(--blok-color-<name>-text)`)
 * are rewritten to today's names. Safe to call multiple times.
 *
 * @param container - Root element to search within (e.g. the editor redactor node)
 */
const migrateMarkProp = (el: HTMLElement, prop: Prop): void => {
  const value = el.style.getPropertyValue(prop);

  if (!value || value === 'transparent') {
    return;
  }

  if (value.startsWith('var(')) {
    const upgraded = upgradeLegacyColorVars(value);

    if (upgraded !== value) {
      el.style.setProperty(prop, upgraded);
    }

    return;
  }

  /* Strip default page background-colors so persisted defaults don't render
   * as a styled <mark>. mapToNearestPresetName already returns null for
   * these inputs, but null only blocks substitution — it does not remove
   * the existing inline value. */
  if (prop === 'background-color' && (isDefaultWhiteBackground(value) || isDefaultDarkBackground(value))) {
    el.style.removeProperty(prop);

    return;
  }

  const name = mapToNearestPresetName(value, PROP_MODE[prop]);

  if (name !== null) {
    el.style.setProperty(prop, colorVarName(name, PROP_MODE[prop]));
  }
};

export function migrateMarkColors(container: Element): void {
  container.querySelectorAll<HTMLElement>('mark').forEach((el) => {
    for (const prop of PROPS) {
      migrateMarkProp(el, prop);
    }
  });
}
