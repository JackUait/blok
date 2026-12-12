/**
 * Opening or closing a menu must not restyle every test id inside it.
 *
 * Chrome keys an attribute invalidation on the attribute's name, not its value.
 * So `[data-state='open'] [data-blok-testid='x']` makes every `data-state` flip
 * restyle each element carrying any `data-blok-testid` below the flipped one.
 * Popovers flip `data-state` on every open and close, and the "/" menu alone
 * holds ~250 test ids. Key the subject on an attribute only its own elements
 * carry (like `data-blok-toast-part`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import postcss, { Rule } from 'postcss';
import type { Node } from 'postcss';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');
const SRC_ROOT = join(REPO_ROOT, 'src');

/** Attributes Blok flips on menus and other big subtrees. */
const STATE_ATTRIBUTES = [ 'data-state', 'data-blok-popover-opened', 'data-blok-top-layer', 'popover' ];

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    return statSync(path).isDirectory() ? walk(path) : [ path ];
  });

/** Splits at top-level characters `isSeparator` accepts, outside (), [] and escapes. */
const splitTopLevel = (selector: string, isSeparator: (char: string) => boolean): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];

    if (char === '\\') {
      i++;
    } else if (char === '(' || char === '[') {
      depth++;
    } else if (char === ')' || char === ']') {
      depth--;
    } else if (depth === 0 && isSeparator(char)) {
      parts.push(selector.slice(start, i));
      start = i + 1;
    }
  }

  return [ ...parts, selector.slice(start) ];
};

const listItems = (selector: string): string[] => splitTopLevel(selector, char => char === ',').map(part => part.trim());

/** The compounds of a complex selector, subject last. */
const compounds = (complex: string): string[] =>
  splitTopLevel(complex.trim(), char => /[\s>+~]/.test(char)).filter(part => part !== '');

const namesAttribute = (compound: string, name: string): boolean =>
  new RegExp(`\\[\\s*${name}\\s*(?:[~|^$*]?=|\\])`).test(compound);

/** Whether a flip of a state attribute above the subject restyles every test id below it. */
const restylesEveryTestId = (complex: string): boolean => {
  const parts = compounds(complex);
  const subject = parts.at(-1) ?? '';
  const ancestors = parts.slice(0, -1);

  return namesAttribute(subject, 'data-blok-testid')
    && ancestors.some(part => STATE_ATTRIBUTES.some(name => namesAttribute(part, name)));
};

/** The nearest rule around `node`, past any at-rules. */
const enclosingRule = (node: Rule): Rule | undefined => {
  let parent: Node['parent'] = node.parent;

  while (parent !== undefined && !(parent instanceof Rule)) {
    parent = parent.parent;
  }

  return parent;
};

/** The rule's selectors with nesting resolved. */
const resolvedSelectors = (rule: Rule): string[] => {
  const own = listItems(rule.selector);
  const parent = enclosingRule(rule);

  if (parent === undefined) {
    return own;
  }

  return resolvedSelectors(parent).flatMap(base => own.map(item => (item.includes('&') ? item.replaceAll('&', base) : `${base} ${item}`)));
};

const offendersIn = (css: string, label: string): string[] => {
  const found: string[] = [];

  postcss.parse(css).walkRules((rule) => {
    found.push(...resolvedSelectors(rule).filter(restylesEveryTestId).map(item => `${label}: ${item}`));
  });

  return found;
};

describe('state ancestor test id subject law', () => {
  it('tells a menu-wide selector from a cheap one', () => {
    expect(restylesEveryTestId("[data-state='open'] [data-blok-testid='x']")).toBe(true);
    expect(restylesEveryTestId("[a][data-state='open']:not([b], [c]) [data-blok-testid='x']")).toBe(true);
    expect(restylesEveryTestId("[data-blok-popover-opened] > [data-blok-testid]")).toBe(true);
    expect(restylesEveryTestId("[popover] [data-blok-testid='x']::before")).toBe(true);
    expect(restylesEveryTestId("[data-state='open'] [data-blok-toast-part='x']")).toBe(false);
    expect(restylesEveryTestId("[data-blok-toast='card'] [data-blok-testid='x']")).toBe(false);
    expect(restylesEveryTestId("[data-state='open'][data-blok-testid='x']")).toBe(false);
    expect(restylesEveryTestId("[data-statex] [data-blok-testid='x']")).toBe(false);
  });

  it('resolves nested rules before judging them', () => {
    expect(offendersIn("[data-state='open'] { & [data-blok-testid='x'] { color: red } }", 'nested')).toEqual([
      "nested: [data-state='open'] [data-blok-testid='x']",
    ]);
    expect(offendersIn("[data-state='open'] { [data-blok-testid='x'] { color: red } }", 'nested')).toEqual([
      "nested: [data-state='open'] [data-blok-testid='x']",
    ]);
  });

  it('keeps every source sheet cheap', () => {
    // view.css ships next to the bundle, for the view output.
    const offenders = [ ...walk(SRC_ROOT).filter(file => file.endsWith('.css')), join(REPO_ROOT, 'view.css') ]
      .flatMap(file => offendersIn(readFileSync(file, 'utf-8'), relative(REPO_ROOT, file)));

    expect(offenders).toEqual([]);
  });
});
