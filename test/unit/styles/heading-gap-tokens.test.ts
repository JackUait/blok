/** Heading levels 4 to 6 have spaces of their own. jsdom has no layout, so this reads the source. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import postcss, { type Declaration, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const root = postcss.parse(readFileSync(resolve(__dirname, '../../../src/styles/block-gaps.css'), 'utf8'));

/** Values of a property in the rules a predicate picks, each with its media query. */
const declared = (property: string, picks: (rule: Rule) => boolean): string[] => {
  const found: string[] = [];

  root.walkDecls(property, (declaration: Declaration) => {
    const rule = declaration.parent;

    if (rule?.type !== 'rule' || !picks(rule)) {
      return;
    }
    const media = rule.parent?.type === 'atrule' && 'params' in rule.parent ? String(rule.parent.params) : 'always';

    found.push(`${media}: ${declaration.value}`);
  });

  return found;
};

const isTokenRule = (rule: Rule): boolean => rule.selector === ':where([data-blok-interface])';
/** The header block's own rule, not the ones for a heading inside another block. */
const isLevel = (level: number) => (rule: Rule): boolean => rule.selector.startsWith('[data-blok-component="header"]:has(') && rule.selector.includes(`[data-blok-heading-level="${level}"]`);

describe('spaces of heading levels 4 to 6', () => {
  it.each([4, 5, 6])('level %i takes level 3\'s spaces until a host sets its own', (level) => {
    expect(declared(`--blok-gap-heading-${level}-above`, isTokenRule)[0]).toBe('always: var(--blok-gap-heading-3-above)');
    expect(declared(`--blok-gap-heading-${level}-below`, isTokenRule)).toEqual(['always: var(--blok-gap-heading-3-below)']);
  });

  it.each([3, 4, 5, 6])('level %i reads its own two tokens', (level) => {
    expect(declared('--_blok-gap-top', isLevel(level))).toEqual([`always: calc(var(--blok-gap-heading-${level}-above) - 7.75px)`]);
    expect(declared('--_blok-gap-bottom', isLevel(level))).toEqual([`always: calc(var(--blok-gap-heading-${level}-below) - 8.75px)`]);
  });

  it('a phone keeps 4 less above level 4', () => {
    expect(declared('--blok-gap-heading-4-above', isTokenRule)[1]).toBe('(max-width: 650px): calc(var(--blok-gap-heading-3-above) - 4px)');
  });
});
