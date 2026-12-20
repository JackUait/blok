/**
 * Icon size rules for the database (src/components/icons/README.md, "Size-true rules"):
 * an icon is 16, 20 or 24 px, and its line is 1.25 px. jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

interface Rule {
  selectors: string[];
  body: string;
}

const rules: Rule[] = [ ...database.matchAll(/([^{}]+)\{([^{}]*)\}/g) ].map((match) => ({
  selectors: match[1].split(/,(?![^(]*\))/).map((part) => part.trim()),
  body: match[2],
}));

/** True when the selector's subject is an `svg`. */
const targetsSvg = (selector: string): boolean => /(^|[\s>])svg(:[a-z-]+(\([^)]*\))?)*$/.test(selector);

/** Not icons from the icons module, or left on purpose. Each needs a reason. */
const EXEMPT: Record<string, string> = {
  '[data-blok-database-number-ring] > svg': 'a gauge drawn in code, not an icon',
  '[data-blok-database-timeline-link-handle]:hover svg[data-blok-database-timeline-link-glyph]': 'a 6px mark inside a 10px dot, not an icon slot',
  '[data-blok-database-timeline-arrows] > svg': 'the dependency arrows drawing over the whole canvas, not an icon',
};

const SIZE = /(?:^|[;\s])(width|height|inline-size|block-size):\s*([^;]+)/g;

/** Size variables. The last test checks their values. */
const SIZE_VARIABLES = [ '--blok-database-chevron-size', '--blok-database-form-add-option-glyph' ];

const isStep = (value: string): boolean =>
  /^(16|20|24)px$/.test(value) || SIZE_VARIABLES.some((name) => value === `var(${name})`);

const custom = (name: string): string[] =>
  [ ...database.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g')) ].map((match) => match[1].trim());

/** The icon selectors of a rule, without the exempt ones. */
const iconSelectors = (rule: Rule): string[] =>
  rule.selectors.filter((selector) => targetsSvg(selector) && EXEMPT[selector] === undefined);

/** Every size a rule gives its icons that is not one of the three steps. */
const wrongSizes = (rule: Rule): string[] => {
  const subjects = iconSelectors(rule);

  return subjects.length === 0
    ? []
    : [ ...rule.body.matchAll(SIZE) ]
      .filter(([ , , value ]) => !isStep(value.trim()))
      .map(([ , property, value ]) => `${subjects[0]} { ${property}: ${value.trim()} }`);
};

const thinned = new Set(
  rules
    .filter((rule) => /stroke-width:\s*1\.0417px/.test(rule.body))
    .flatMap((rule) => rule.selectors)
);

describe('database icon sizes', () => {
  it('shows every icon at 16, 20 or 24 px', () => {
    expect(rules.flatMap(wrongSizes)).toEqual([]);
  });

  it('keeps the line at 1.25 px on every 24 px icon', () => {
    const thick = rules
      .filter((rule) => /(?:^|[;\s])(?:width|inline-size):\s*24px/.test(rule.body))
      .flatMap((rule) => rule.selectors.filter(targetsSvg))
      .filter((selector) => !thinned.has(`${selector} [stroke-width]`));

    expect(thick).toEqual([]);
  });

  it('has no size variable between the three steps', () => {
    expect(SIZE_VARIABLES.flatMap(custom).filter((value) => !/^(16|20|24)px$/.test(value))).toEqual([]);
  });
});
