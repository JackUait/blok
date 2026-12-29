/**
 * Core writes marks on a block's holder: its depth, its neighbors, its selection. A rule that
 * sets an inherited value for such a mark restyles everything inside the block when the mark
 * changes. Tab on a line with 600 marks styled 1,238 elements more for one custom property that
 * only pictures read.
 *
 * Set the value on the element that reads it, or register the property with `inherits: false`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import postcss from 'postcss';
import type { Declaration } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

import { NO_MARKS } from '../../../src/shared/neighbor-marks';

const STYLES = resolve(__dirname, '../../../src/styles');
const MARKS = new Set([ ...Object.keys(NO_MARKS), 'data-blok-depth', 'data-blok-selected', 'data-blok-plate-leaving', 'data-blok-drag-source' ]);
const INHERITED = /^(?:color|cursor|direction|font(?:-.+)?|letter-spacing|line-height|list-style(?:-.+)?|pointer-events|quotes|tab-size|text-(?:align|indent|transform|wrap)|user-select|visibility|white-space|word-(?:break|spacing)|overflow-wrap)$/;

/** Changes only when a heading or page link becomes the first or second block of a container. The plate and the phone button inside the holder read it. */
const KNOWN = [ '--_blok-gap-top' ];

/** Whether the element the selector styles is the one that wears the mark. */
const stylesMarked = (selector: selectorParser.Selector): boolean => {
  const start = selector.nodes.reduce((at, node, index) => (node.type === 'combinator' ? index + 1 : at), 0);
  const last = selector.nodes.slice(start);

  if (last.some((node) => selectorParser.isPseudoElement(node))) {
    return false;
  }

  return last.some((node) =>
    (node.type === 'attribute' && MARKS.has(node.attribute))
    || (node.type === 'pseudo' && [ ':is', ':where', ':not' ].includes(node.value) && node.nodes.some(stylesMarked)));
};

const isMarkedRule = (selector: string): boolean => {
  const found: boolean[] = [];

  selectorParser((root) => {
    found.push(...root.nodes.map(stylesMarked));
  }).processSync(selector);

  return found.includes(true);
};

const heldBack = (css: string): Set<string> => {
  const names = new Set<string>();

  postcss.parse(css).walkAtRules('property', (rule) => {
    rule.walkDecls('inherits', ({ value }) => {
      if (value === 'false') {
        names.add(rule.params);
      }
    });
  });

  return names;
};

const offendersIn = (css: string, registered: Set<string>): string[] => {
  const found: string[] = [];
  const reachesInside = ({ prop }: Declaration): boolean => prop.startsWith('--') ? !registered.has(prop) && !KNOWN.includes(prop) : INHERITED.test(prop);

  postcss.parse(css).walkRules((rule) => {
    if (isMarkedRule(rule.selector)) {
      rule.each((node) => {
        if (node.type === 'decl' && reachesInside(node)) {
          found.push(`${rule.selector.replace(/\s+/g, ' ')} { ${node.prop} }`);
        }
      });
    }
  });

  return found;
};

describe('holder mark inheritance law', () => {
  it('tells a value that goes into the block from one that stays on the holder', () => {
    const registered = heldBack('@property --near { syntax: "*"; inherits: false; }');

    expect(offendersIn('[data-blok-depth] { --far: 1 }', registered)).toEqual([ '[data-blok-depth] { --far }' ]);
    expect(offendersIn(':where([slot], [r] > [data-blok-depth]:not([data-blok-depth="0"])) { --far: 1 }', registered)).toHaveLength(1);
    expect(offendersIn('[holder]:not([data-blok-selected]) { color: red }', registered)).toHaveLength(1);
    expect(offendersIn('[data-blok-depth] { --near: 1; margin-top: 1px }', registered)).toEqual([]);
    expect(offendersIn('[data-blok-depth] > [content] { --far: 1 }', registered)).toEqual([]);
    expect(offendersIn('[data-blok-selected]::after { color: red }', registered)).toEqual([]);
  });

  it('keeps every value that depends on a mark out of the block', () => {
    const files = readdirSync(STYLES, { recursive: true, encoding: 'utf-8' }).filter((name) => name.endsWith('.css'));
    const sheets = files.map((name) => ({ name, css: readFileSync(join(STYLES, name), 'utf-8') }));
    const registered = new Set(sheets.flatMap(({ css }) => [ ...heldBack(css) ]));

    expect(sheets.flatMap(({ name, css }) => offendersIn(css, registered).map((found) => `${name}: ${found}`))).toEqual([]);
  });
});
