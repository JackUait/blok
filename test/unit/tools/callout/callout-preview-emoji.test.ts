import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../../src/styles/block-preview/lists.css'), 'utf8');
const still = css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)'));

describe('callout toolbox preview', () => {
  it('draws the emoji at the real callout size, 16.8px on 16px text', () => {
    const rule = still.match(/\[data-blok-preview='callout'\] \[data-emoji\] \{([^}]*)\}/);

    expect(rule?.[1]).toMatch(/font-size:\s*1\.05em;/);
  });
});
