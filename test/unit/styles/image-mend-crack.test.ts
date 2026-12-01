import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IconImageBroken20 } from '../../../src/components/icons';

const css = readFileSync(resolve(__dirname, '../../../src/styles/image.css'), 'utf8');

const ruleFor = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);

  if (at === -1) {
    throw new Error(`no rule for ${selector}`);
  }

  return css.slice(at, css.indexOf('}', at));
};

// The mend animation reaches into IconImageBroken20. The icon is a whole frame with one crack.
describe('broken image mends by healing its one crack', () => {
  it('the broken icon has a frame, one crack and a sun', () => {
    expect(IconImageBroken20.match(/<path /g)).toHaveLength(1);
    expect(IconImageBroken20.match(/<rect /g)).toHaveLength(1);
    expect(IconImageBroken20.match(/<circle /g)).toHaveLength(1);
  });

  it('no rule addresses pieces the icon does not have', () => {
    expect(css).not.toMatch(/svg\[data-icon="broken"\][^{]*nth-of-type/);
  });

  it('mending fades the crack out, and unmending brings it back', () => {
    expect(ruleFor('.blok-image-error[data-role="mend-state"] svg[data-icon="broken"] path')).toContain('blok-image-mend-crack');
    expect(ruleFor('.blok-image-error[data-unmended="true"] svg[data-icon="broken"] path')).toContain('blok-image-unmend-crack');
  });
});
