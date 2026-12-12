/**
 * A rule with `:hover` before a combinator (`A:hover > B`, `A:is(:hover, …) B`)
 * must give B a rare feature: a class, an id, a tag other than div/span/svg,
 * or an attribute other than `data-blok-testid`.
 *
 * Chrome keeps one invalidation set for `:hover`, shared by every rule. When
 * an element gains or loses hover, every element below it that matches any
 * such rule's subject feature restyles, even where the rule can never match.
 * A bare `*` restyles everything below; `svg` restyles every menu icon. When
 * the subject keeps its tag, Chrome keys on the tag, so `svg:where([x])` does
 * not help: hoist the state into a custom property the svg reads instead.
 * Measured in Chrome 157 and 159 on the "/" menu: the pointer entering it
 * restyled 1,052 elements, and 5 once no such rule was left.
 *
 * This cannot see a subject attribute that every row carries
 * (`[data-blok-popover-item-icon]`). toolbox-restyle.spec.ts measures that.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import postcss from 'postcss';
import type { Rule } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const SRC = join(ROOT, 'src');

const cssFiles = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);

  if (statSync(path).isDirectory()) {
    return cssFiles(path);
  }

  return name.endsWith('.css') ? [path] : [];
});

/** Full selectors of a rule, with native nesting resolved against its parents. */
const resolvedSelectors = (rule: Rule): string[] => {
  const parent = rule.parent;
  const own = rule.selectors;

  if (parent === undefined || parent.type !== 'rule') {
    return own;
  }

  return resolvedSelectors(parent).flatMap(outer => own.map(inner => (
    inner.includes('&') ? inner.replace(/&/g, `:is(${outer})`) : `${outer} ${inner}`
  )));
};

type Node = selectorParser.Node;

/** Tags too common to narrow anything; every menu row has an svg. `*` is a universal node, not a tag. */
const COMMON_TAGS = new Set(['div', 'span', 'svg']);

/** The nodes after the last combinator, pseudo-elements left out. */
const lastCompound = (nodes: Node[]): Node[] => {
  const index = nodes.map(node => node.type).lastIndexOf('combinator');

  return nodes.slice(index + 1).filter(node => !(node.type === 'pseudo' && node.value.startsWith('::')));
};

/**
 * True when a compound carries a feature Chrome can match narrowly. A `:where()`
 * or `:is()` counts only when the compound has no tag: measured, `svg:where([x])`
 * still restyles every svg.
 */
const hasRareFeature = (compound: Node[]): boolean => compound.some((node) => {
  if (node.type === 'class' || node.type === 'id') {
    return true;
  }
  if (node.type === 'tag') {
    return !COMMON_TAGS.has(node.value.toLowerCase());
  }
  if (node.type === 'attribute') {
    return node.attribute !== 'data-blok-testid';
  }
  if (node.type === 'pseudo' && (node.value === ':where' || node.value === ':is') && node.nodes.length > 0) {
    return !compound.some(other => other.type === 'tag')
      && node.nodes.every(branch => hasRareFeature(lastCompound(branch.nodes)));
  }

  return false;
});

/** True when `:hover` sits in a compound that a combinator follows. */
const hoverBeforeCombinator = (nodes: Node[]): boolean => {
  const last = nodes.map(node => node.type).lastIndexOf('combinator');

  return nodes.slice(0, Math.max(0, last)).some(node => node.type === 'pseudo' && node.toString().includes(':hover'));
};

const offenders = (): string[] => {
  const found: string[] = [];

  cssFiles(SRC).forEach((file) => {
    postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
      resolvedSelectors(rule).forEach((selector) => {
        if (!selector.includes(':hover')) {
          return;
        }
        selectorParser((root) => {
          root.each((complex) => {
            if (hoverBeforeCombinator(complex.nodes) && !hasRareFeature(lastCompound(complex.nodes))) {
              found.push(`${relative(ROOT, file)}: ${complex.toString().trim()}`);
            }
          });
        }).processSync(selector);
      });
    });
  });

  return found;
};

describe(':hover before a combinator', () => {
  it('gives the matched element a rare feature', () => {
    expect(offenders()).toEqual([]);
  });
});
