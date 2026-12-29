/**
 * A state above a part must not restyle everything below it.
 *
 * Chrome keeps one list per state (`:has()`, `:hover`, `:focus…`, `:active`)
 * of what may change below it, for all sheets together. A rule like
 * `[a]:has(> [b]) > button` puts every button on that list, so each focus move
 * in a table of 50 rows restyled 124 buttons and their icons, seven times per
 * value. A subject with no feature at all (`[a]:hover > *`) puts everything on
 * it. Give the subject an attribute of its own.
 *
 * The marks core sets on a block count as states too. The block can be a table,
 * and `[a][aria-current] > div` then restyles every `div` in all its cells.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { __unstable__loadDesignSystem } from '@tailwindcss/node';
import postcss, { Rule } from 'postcss';
import type { Node } from 'postcss';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');
const SRC_ROOT = join(REPO_ROOT, 'src');
const STYLES_ENTRY = join(SRC_ROOT, 'styles/main.css');
const CLASS_FILE = /\.(ts|tsx|vue|html|css)$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
/** What core sets on the holder of a block, see blockSelection.ts and selection-manager.ts. */
const BLOCK_MARK = 'aria-current|data-blok-(?:selected|navigation-focused|toolbar-target|stretched|drag-source|drop-parent)';
const STATE = new RegExp(`:(?:has\\(|hover|focus|active)|\\[(?:${BLOCK_MARK})(?![\\w-])`);

/** Tags that stand in every table row, toolbar or text. */
const COMMON_TAG = /^(?:a|button|div|input|li|p|path|span|svg)(?![\w-])/i;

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

/** The compound without its `:name(...)` groups, and the bodies of its `:is()` and `:where()` lists. */
const splitFunctional = (compound: string): { own: string; lists: string[] } => {
  const match = /::?([\w-]+)\(/.exec(compound);

  if (match === null) {
    return { own: compound, lists: [] };
  }
  const open = match.index + match[0].length;
  const body = splitTopLevel(compound.slice(open), char => char === ')')[0];
  const rest = splitFunctional(compound.slice(0, match.index) + compound.slice(open + body.length + 1));

  return { own: rest.own, lists: /^(?:is|where)$/.test(match[1]) ? [ body, ...rest.lists ] : rest.lists };
};

/** Whether the compound has a class, id, attribute or rare tag Chrome can key on. */
const isNamed = (compound: string): boolean => {
  const { own, lists } = splitFunctional(compound);
  const rareTag = /^[a-zA-Z]/.test(own) && !COMMON_TAG.test(own);

  return rareTag || /(?:^|[^\\])[.#[]/.test(own) || lists.some(body => listItems(body).every(item => isNamed(compounds(item).at(-1) ?? '')));
};

/** Whether a change of state above the subject restyles all or most of what is below. */
const restylesAllBelow = (complex: string): boolean => {
  const parts = compounds(complex);

  return parts.slice(0, -1).some(part => STATE.test(part)) && !isNamed(parts.at(-1) ?? '');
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
    found.push(...resolvedSelectors(rule).filter(restylesAllBelow).map(item => `${label}: ${item}`));
  });

  return found;
};

/** Class tokens Tailwind can turn into a state above a subject: `group-*`, `in-*` and arbitrary variants with a state. */
const harvest = (source: string): string[] =>
  [ ...source.matchAll(/(?<=^|[\s'"`])(?:[\w:-]*(?:group-|in-)|[\w:-]*\[[^\s'"`\]]*(?::(?:has|hover|focus|active)|\[(?:aria-current|data-blok-)))[^\s'"`]+/g) ].map(([ token ]) => token);

const CANARY = '[&:hover_*]:mt-2';

const loadCompiler = async (): Promise<(candidates: string[]) => string[]> => {
  const design = await __unstable__loadDesignSystem(readFileSync(STYLES_ENTRY, 'utf-8'), { base: dirname(STYLES_ENTRY) });

  return candidates => design.candidatesToCss(candidates).filter((css): css is string => css !== null);
};

describe('state above a named subject law', () => {
  it('tells a selector that restyles all below from a cheap one', () => {
    expect(restylesAllBelow('[a]:has(> [b]) > button')).toBe(true);
    expect(restylesAllBelow('[a]:hover > *')).toBe(true);
    expect(restylesAllBelow('[a]:not(:has([b])) > :not([c])')).toBe(true);
    expect(restylesAllBelow('[a]:focus-within ::after')).toBe(true);
    expect(restylesAllBelow('[a]:hover :is([b], span)')).toBe(true);
    expect(restylesAllBelow('[a]:hover [b] > svg')).toBe(true);
    expect(restylesAllBelow('[a]:hover > button[b]')).toBe(false);
    expect(restylesAllBelow('[a]:hover > .b')).toBe(false);
    expect(restylesAllBelow('[a]:hover :where([b], .c)::after')).toBe(false);
    expect(restylesAllBelow('[a]:hover [b] img')).toBe(false);
    expect(restylesAllBelow('[a] > button:hover')).toBe(false);
    expect(restylesAllBelow('.a[aria-current="true"] > div')).toBe(true);
    expect(restylesAllBelow('[data-blok-selected] [b] svg')).toBe(true);
    expect(restylesAllBelow('.a[aria-current="true"] > [b]')).toBe(false);
    expect(restylesAllBelow('[data-blok-selected-count] > div')).toBe(false);
    expect(restylesAllBelow('[a] > *')).toBe(false);
  });

  it('resolves nested rules before judging them', () => {
    expect(offendersIn('[a]:hover { > span { color: red } }', 'nested')).toEqual([ 'nested: [a]:hover > span' ]);
    expect(offendersIn('[a]:hover { & [b] { color: red } }', 'nested')).toEqual([]);
  });

  it('keeps every source sheet cheap', () => {
    // view.css ships next to the bundle, for the view output.
    const offenders = [ ...walk(SRC_ROOT).filter(file => file.endsWith('.css')), join(REPO_ROOT, 'view.css') ]
      .flatMap(file => offendersIn(readFileSync(file, 'utf-8'), relative(REPO_ROOT, file)));

    expect(offenders).toEqual([]);
  });

  it('keeps every compiled class cheap', async () => {
    const candidates = new Set(walk(SRC_ROOT)
      .filter(file => CLASS_FILE.test(file) && !TEST_FILE.test(file))
      .flatMap(file => harvest(readFileSync(file, 'utf-8'))));
    const compile = await loadCompiler();

    expect(harvest(`cls('${CANARY}')`)).toEqual([ CANARY ]);
    expect(compile([ CANARY ]).flatMap(css => offendersIn(css, 'tailwind'))).toHaveLength(1);
    expect(compile([ ...candidates ]).flatMap(css => offendersIn(css, 'tailwind'))).toEqual([]);
  });
});
