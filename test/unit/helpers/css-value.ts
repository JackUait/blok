/**
 * `value` as the CSSOM writes it back for `property`. Browsers and jsdom 30+
 * normalise on read (`translate(0px, 0px)` reads `translate(0px)`), so a test
 * compares a written style in that form, not as typed.
 * @param property - a CSS property name, kebab case
 * @param value - the value as a test would type it
 */
export const cssValue = (property: string, value: string): string => {
  const probe = document.createElement('div');

  probe.style.setProperty(property, value);

  const written = probe.style.getPropertyValue(property);

  if (written === '') {
    throw new Error(`The CSSOM drops ${property}: ${value}`);
  }

  return written;
};
