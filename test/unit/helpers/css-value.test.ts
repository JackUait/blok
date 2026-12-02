import { describe, expect, it } from 'vitest';

import { cssValue } from './css-value';

describe('cssValue', () => {
  it('gives a value back in the form the CSSOM writes it', () => {
    const probe = document.createElement('div');

    probe.style.transform = 'translate(0px, 0px) scale(1)';
    expect(cssValue('transform', 'translate(0px, 0px) scale(1)')).toBe(probe.style.transform);
  });

  it('refuses a value the CSSOM drops, so a bad write cannot match it', () => {
    expect(() => cssValue('transform', 'not a transform')).toThrow(/drops/);
  });
});
