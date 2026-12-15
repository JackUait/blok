/**
 * The Filter and Sort property pickers (notion-motion.md Round 5, filter-field.png).
 * jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const rulesFor = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g) ]
    .filter((match) => match[1].split(',').some((part) => part.trim() === selector))
    .map((match) => match[2])
    .join(' ');

describe('database property picker css', () => {
  it('a panel field never shrinks below its 28px when a long list fills the panel', () => {
    expect(rulesFor('[data-blok-database-panel-input]')).toContain('flex-shrink: 0');
  });

  // notion-motion.md Round 14: in a 290px View settings the name field is 230 wide, 48px in. After the 28px glyph that leaves an 8px gap.
  it('the view name field sits 8px after the layout glyph', () => {
    expect(rulesFor('[data-blok-database-view-name-row]')).toContain('gap: var(--blok-space-2)');
  });

  // notion-motion.md Round 88 §1 #3 (r88-n-setnum-kids.raw): Number's value row is pad 4 8 8 (Blok's field margin 4 8), so the rule popup is 75, not 71.
  it('a Number filter rule\'s value field keeps 8px under it', () => {
    expect(rulesFor('[data-blok-database-panel-input][data-blok-database-filter-number-value]')).toContain('margin-block-end: var(--blok-space-2)');
  });

  it('only the property list scrolls, so the search and the footer stay in view', () => {
    const list = rulesFor('[data-blok-database-picker-list]');

    expect(list).toContain('min-height: 0');
    expect(list).toContain('overflow-y: auto');
    expect(list).toContain('flex: 1 1 auto');
  });

  it('the picker search keeps 28px and its text inset, and paints the 2px blue field ring on focus', () => {
    const rest = rulesFor('[data-blok-database-picker-search]');
    const focused = [ ...database.matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g) ]
      .filter((match) => match[1].includes('input[data-blok-database-picker-search]') && match[1].includes(':focus'))
      .map((match) => match[2])
      .join(' ');

    expect(rest).toContain('border: var(--blok-border-width-hairline) solid transparent');
    expect(rest).toContain('padding-block: calc(var(--blok-space-0-75) - var(--blok-border-width-hairline))');
    expect(rest).toContain('padding-inline: calc(var(--blok-space-1-5) - var(--blok-border-width-hairline))');
    expect(focused).toContain('border-color: var(--blok-blue-line-focus)');
    expect(focused).toContain('box-shadow: inset 0 0 0 1px var(--blok-blue-line-focus)');
    expect(focused).not.toMatch(/outline: [^n]/);
  });
});
