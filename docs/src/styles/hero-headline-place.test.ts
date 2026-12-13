import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERO = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'blocks-hero.css'), 'utf8');

const px = (selector: string, property: string): number => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(HERO)?.[1] ?? '';
  return Number(new RegExp(`(?:^|[;\\s])${property}:\\s*(\\d+)px`).exec(body)?.[1]);
};

// The headline is centered by auto margins in the space above the buttons.
// That space must start at the tab's bottom edge, or the headline sits low.
describe('the hero headline', () => {
  it('centers between the bottom of the 3.0 tab and the buttons', () => {
    expect(px('.hh.ends', 'padding-top')).toBe(px('.bento .eyebrow.tab', 'height'));
  });
});
