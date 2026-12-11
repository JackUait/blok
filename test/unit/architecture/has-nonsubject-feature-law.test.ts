/**
 * A rule with `:has()` before a combinator (`A:has(x) > B`) must give B a
 * rare feature: a class, an id, a tag other than div/span, or an attribute
 * other than `data-blok-testid`.
 *
 * Measured in Chrome: when an attribute named inside any `:has()` changes
 * (`hidden`, `data-blok-focused`, `aria-selected`…), every element below the
 * changed one's parent that matches such a rule's subject feature restyles,
 * even for rules that match nothing (likely one shared invalidation set). A
 * bare `*`, `:first-child`, or a `[data-blok-testid]` that nearly every node
 * carries matches them all.
 * Measured on the toolbox (about 570 nodes): one arrow key or one scroll
 * thumb toggle restyled the whole menu, 1,052 styles. With rare features: 48.
 *
 * `:where()` / `:is()` count when every branch has a rare feature, so a
 * rewrite can keep the old specificity.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import postcss from 'postcss';
import type { Rule } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STYLES = join(ROOT, 'src/styles');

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

/** Tags too common to narrow anything. `*` is a universal node, not a tag. */
const COMMON_TAGS = new Set(['div', 'span']);

/** True when a compound carries a feature Chrome can match narrowly. */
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
    return node.nodes.every(branch => hasRareFeature(lastCompound(branch.nodes)));
  }

  return false;
});

/** The nodes after the last combinator, pseudo-elements left out. */
const lastCompound = (nodes: Node[]): Node[] => {
  const index = nodes.map(node => node.type).lastIndexOf('combinator');

  return nodes.slice(index + 1).filter(node => !(node.type === 'pseudo' && node.value.startsWith('::')));
};

/** True when a `:has()` sits in a compound that a combinator follows. */
const hasBeforeCombinator = (nodes: Node[]): boolean => {
  const last = nodes.map(node => node.type).lastIndexOf('combinator');
  let found = false;

  nodes.slice(0, Math.max(0, last)).forEach((node) => {
    if (node.type === 'pseudo' && node.toString().includes(':has(')) {
      found = true;
    }
  });

  return found;
};

const offenders = (): string[] => {
  const found: string[] = [];

  cssFiles(STYLES).forEach((file) => {
    postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
      resolvedSelectors(rule).forEach((selector) => {
        if (!selector.includes(':has(')) {
          return;
        }
        selectorParser((root) => {
          root.each((complex) => {
            if (hasBeforeCombinator(complex.nodes) && !hasRareFeature(lastCompound(complex.nodes))) {
              found.push(`${relative(ROOT, file)}: ${complex.toString().trim()}`);
            }
          });
        }).processSync(selector);
      });
    });
  });

  return found;
};

describe(':has() before a combinator', () => {
  it('gives the matched element a rare feature', () => {
    expect(offenders()).toEqual([]);
  });
});
