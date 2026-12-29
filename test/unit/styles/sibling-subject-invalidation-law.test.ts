/**
 * Adding or removing a block must not restyle every block after it.
 *
 * A rule like `[a] ~ *` or `[a] + *::after` ends in a `+`/`~` step to a subject
 * with no tag, class, id or attribute. Once the page has shown MathML (any
 * equation), Chrome then restyles every later sibling's whole subtree on each
 * node inserted or removed anywhere: ~7,000 elements and 60-150ms per Enter or
 * Backspace on the playground. `[a] ~ .b`, `[a] + :where([b], [c])` and
 * `[a] + * .b` stay cheap. Give the subject an attribute, or list its kinds in
 * `:where(...)` to keep the specificity.
 *
 * The same goes for what stands before the `+`/`~`. After a theme change, Chrome
 * applies a rule like `[a] > button + button` to every button on the page when a
 * child leaves or joins the middle of the editor. `* + [b]` hits only `[b]`, but
 * still walks the whole page. Name an attribute or a class before the sign, or
 * write `[a] > button:not(:first-child)`.
 *
 * Position by count works the same way. Chrome keeps one list for all of
 * `:nth-child()`, `:nth-of-type()`, `:first-of-type` and their kin, and reads it
 * for everything after a child that leaves. A rule for any element or any `div`
 * (`> :nth-child(2)`, `> div:first-of-type`) then hits every block, and
 * `[a]:nth-child(2) [b]` searches inside every block. `[a]:nth-child(2)` stays
 * cheap. Let the builder mark the element, or give it its place as `--i`.
 *
 * `[a]:has(+ [b])` asks every `[a]` again when a child joins or leaves the
 * parent they share: one more table row styled every cell of the table. Let the
 * builder mark the element whose next one is `[b]`.
 *
 * One such rule anywhere is enough, so every sheet and every compiled class is
 * checked.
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

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    return statSync(path).isDirectory() ? walk(path) : [ path ];
  });

/** Splits at `separator` outside (), [] and escapes. */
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

/** The subject compound and the combinator in front of it (' ' for descendant, '' for none). */
const lastStep = (complex: string): { combinator: string; subject: string } => {
  const text = complex.trim();
  let depth = 0;
  let cut = -1;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '\\') {
      i++;
    } else if (char === '(' || char === '[') {
      depth++;
    } else if (char === ')' || char === ']') {
      depth--;
    } else if (depth === 0 && /[\s>+~]/.test(char)) {
      cut = i;
    }
  }
  if (cut === -1) {
    return { combinator: '', subject: text };
  }
  const before = text.slice(0, cut + 1).trimEnd();
  const combinator = /[>+~]$/.test(before) ? before[before.length - 1] : ' ';

  return { combinator, subject: text.slice(cut + 1) };
};

/** Removes `:name(...)` groups, keeping the rest of the compound. */
const dropFunctional = (compound: string, names: RegExp): string => {
  const match = names.exec(compound);

  if (match === null) {
    return compound;
  }
  let depth = 0;
  let end = match.index + match[0].length - 1;

  for (; end < compound.length; end++) {
    if (compound[end] === '\\') {
      end++;
    } else if (compound[end] === '(') {
      depth++;
    } else if (compound[end] === ')' && --depth === 0) {
      break;
    }
  }

  return dropFunctional(compound.slice(0, match.index) + compound.slice(end + 1), names);
};

/** What stands inside a `:is(` or `:where(` whose text starts right after the sign. */
const insideList = (text: string): string => {
  let depth = 0;

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')' && depth-- === 0) {
      return text.slice(0, i);
    }
  }

  return text;
};

/** Whether the compound has a tag, class, id or attribute Chrome can key on. `:not()` and `:has()` do not count. */
const hasFeature = (compound: string): boolean => {
  const own = dropFunctional(compound, /:(?:not|has)\(/);
  const outer = dropFunctional(own, /::?[\w-]+\(/);
  const ownFeature = /^[a-zA-Z\\]/.test(outer) || /(?:^|[^\\])[.#[]/.test(outer);
  const lists = [ ...own.matchAll(/:(?:is|where)\(/g) ];

  return ownFeature || lists.some(({ index }) => {
    const inner = own.slice(index).replace(/^:(?:is|where)\(/, '');
    const body = insideList(inner);

    return listItems(body).every(item => hasFeature(lastStep(item).subject));
  });
};

/** Whether the selector restyles every later sibling's subtree on any insert. */
const restylesLaterSiblings = (complex: string): boolean => {
  const { combinator, subject } = lastStep(complex);

  return (combinator === '+' || combinator === '~') && !hasFeature(subject);
};

/** Whether the compound has a class, id or attribute. A tag does not count: Chrome keeps no sibling set per tag. */
const hasKey = (compound: string): boolean => {
  const own = dropFunctional(compound, /:(?:not|has)\(/);
  const outer = dropFunctional(own, /::?[\w-]+\(/);

  return /(?:^|[^\\])[.#[]/.test(outer) || [ ...own.matchAll(/:(?:is|where)\(/g) ].some(({ index }) => {
    const inner = own.slice(index).replace(/^:(?:is|where)\(/, '');

    return listItems(insideList(inner)).every(item => hasKey(lastStep(item).subject));
  });
};

/** Whether the selector pairs any element with what follows it, so Chrome checks it on every child that leaves or joins. */
const pairsAnyElement = (complex: string): boolean => {
  const { combinator, subject } = lastStep(complex);

  if (combinator === '') {
    return false;
  }
  const text = complex.trim();
  const before = text.slice(0, text.length - subject.length).trimEnd();
  const rest = combinator === ' ' ? before : before.slice(0, -1).trimEnd();

  return ((combinator === '+' || combinator === '~') && rest !== '' && !hasKey(lastStep(rest).subject)) || pairsAnyElement(rest);
};

const POSITION = /:(?:nth-(?:last-)?(?:child|of-type)\(|(?:first|last|only)-of-type)/;

/** Whether a compound picked by position can match any block, whose holder is a plain `div`. */
const countsAnyElement = (compound: string): boolean => {
  const plain = dropFunctional(compound.replace(/\\./g, '_'), /:(?:not|has)\(/);
  const tag = /^[a-zA-Z][\w-]*/.exec(plain)?.[0].toLowerCase() ?? 'div';

  return POSITION.test(plain) && tag === 'div' && !hasKey(compound);
};

/** Whether the selector picks by position among elements it does not name, or looks inside what it picked. */
const countsPositions = (complex: string, isSubject = true): boolean => {
  const { combinator, subject } = lastStep(complex);
  const plain = dropFunctional(subject.replace(/\\./g, '_'), /:(?:not|has)\(/);

  if (POSITION.test(plain) && (!isSubject || countsAnyElement(subject))) {
    return true;
  }
  if (combinator === '') {
    return false;
  }
  const text = complex.trim();
  const before = text.slice(0, text.length - subject.length).trimEnd();

  return countsPositions(combinator === ' ' ? before : before.slice(0, -1).trimEnd(), false);
};

/** The compounds that ask what follows them, `[a]` in `[a]:has(+ [b]) > [c]`. */
const askedForNext = (complex: string): string[] => {
  const { combinator, subject } = lastStep(complex);
  const own = /:has\(\s*[+~]/.test(subject) ? [ dropFunctional(subject, /:has\(/) ] : [];

  if (combinator === '') {
    return own;
  }
  const text = complex.trim();
  const before = text.slice(0, text.length - subject.length).trimEnd();

  return [ ...own, ...askedForNext(combinator === ' ' ? before : before.slice(0, -1).trimEnd()) ];
};

/** May ask what follows them: each parent holds one of them, or the few of a menu or a toolbar. Never a block, a row, a cell or a card. */
const FEW_IN_THEIR_PARENT = new Set([
  '.blok-image-uploading__sep',
  ':not([data-blok-database-timeline-toolbar-spacer]):not(:last-child):not()::before',
  '[data-blok-database-calendar-event-title]',
  '[data-blok-database-confirm-title]',
  '[data-blok-database-drawer-page-head]',
  '[data-blok-database-drawer-prop-handle]',
  '[data-blok-database-property-menu-name-input]',
  '[data-blok-database-search-input]',
  '[data-blok-database-title]',
  '[data-blok-database-title]:is(:empty, [data-blok-empty="true"])::after',
  '[data-blok-page-cover]',
  '[data-blok-popover-item-separator]',
  // Only the selected blocks of one table cell.
  '[data-blok-selected="true"]',
  // The arrow of a callout.
  'button',
]);

const isCostly = (complex: string): boolean =>
  restylesLaterSiblings(complex) || pairsAnyElement(complex) || countsPositions(complex);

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
    found.push(...resolvedSelectors(rule).filter(isCostly).map(item => `${label}: ${item}`));
  });

  return found;
};

/** Class tokens Tailwind can turn into a `+`/`~` rule or a rule by position. */
const harvest = (source: string): string[] =>
  [ ...source.matchAll(/(?<=^|[\s'"`])(?:[\w:-]*\[[^\s'"`\]]*(?:[+~]|:nth-|-of-type)[^\s'"`\]]*\]:|[\w:-]*(?:peer-|nth-|-of-type:|odd:|even:))[^\s'"`]+/g) ].map(([ token ]) => token);

const CANARY = '[&~*]:mt-2';

const loadCompiler = async (): Promise<(candidates: string[]) => string[]> => {
  const design = await __unstable__loadDesignSystem(readFileSync(STYLES_ENTRY, 'utf-8'), { base: dirname(STYLES_ENTRY) });

  return candidates => design.candidatesToCss(candidates).filter((css): css is string => css !== null);
};

describe('sibling subject invalidation law', () => {
  it('tells a whole-subtree selector from a cheap one', () => {
    expect(restylesLaterSiblings('[a] ~ *')).toBe(true);
    expect(restylesLaterSiblings('[a] + *::after')).toBe(true);
    expect(restylesLaterSiblings('[a]+:after')).toBe(true);
    expect(restylesLaterSiblings('[dir="rtl"] [a] + ::after')).toBe(true);
    expect(restylesLaterSiblings('[a] + :not(.b)')).toBe(true);
    expect(restylesLaterSiblings('[a] ~ :is(.b, *)')).toBe(true);
    expect(restylesLaterSiblings('[a] ~ [b] ~ *')).toBe(true);
    expect(restylesLaterSiblings('[a] ~ .b')).toBe(false);
    expect(restylesLaterSiblings('[a] ~ .b::before')).toBe(false);
    expect(restylesLaterSiblings('[a] + :where([b], [c])::after')).toBe(false);
    expect(restylesLaterSiblings('[a] + * .b')).toBe(false);
    expect(restylesLaterSiblings('[a] + .b > *')).toBe(false);
    expect(restylesLaterSiblings('* + [a]')).toBe(false);
    expect(restylesLaterSiblings('[a]:has(+ *)')).toBe(false);
    expect(restylesLaterSiblings('[w] > :not([a])')).toBe(false);
    expect(restylesLaterSiblings('li + li')).toBe(false);
    expect(restylesLaterSiblings('.\\[\\&\\+\\*\\]\\:mt-2 + *')).toBe(true);
  });

  it('tells a pair that starts at any element from one that starts at a marked one', () => {
    expect(pairsAnyElement('[a] > button + button')).toBe(true);
    expect(pairsAnyElement('[a] > button + button::before')).toBe(true);
    expect(pairsAnyElement('[a] > * + :is([b], [c])')).toBe(true);
    expect(pairsAnyElement('[a] > :first-child ~ [b] > [c]')).toBe(true);
    expect(pairsAnyElement('[a] > :is([b], span) + [c]')).toBe(true);
    expect(pairsAnyElement('[a] + button')).toBe(false);
    expect(pairsAnyElement('.a ~ [b] > * [c]')).toBe(false);
    expect(pairsAnyElement(':is([a], .b) + [c]')).toBe(false);
    expect(pairsAnyElement('[a] > button:not(:first-child)')).toBe(false);
    expect(pairsAnyElement('button:has(+ [a])')).toBe(false);
  });

  it('tells a place counted among all blocks from one among marked elements', () => {
    expect(countsPositions('[a] > :nth-child(2)')).toBe(true);
    expect(countsPositions('[a] > div:first-of-type')).toBe(true);
    expect(countsPositions('[a] > *:nth-last-child(2)::before')).toBe(true);
    expect(countsPositions('[a] > :is([b], div):nth-of-type(2)')).toBe(true);
    expect(countsPositions('[a]:nth-child(2) [b]')).toBe(true);
    expect(countsPositions('[a]:nth-child(2) > [b] [c]')).toBe(true);
    expect(countsPositions('[a] > [b]:nth-child(2)')).toBe(false);
    expect(countsPositions('.b:nth-child(2)::before')).toBe(false);
    expect(countsPositions('[a] > :is([b], [c]):is(:first-child, :nth-child(2))')).toBe(false);
    expect(countsPositions('[a] > :is(div, [c]):is(:first-child, :nth-child(2))')).toBe(true);
    expect(countsPositions('[a] > span:nth-child(2)')).toBe(false);
    expect(countsPositions('[a] > :first-child [b]')).toBe(false);
    expect(countsPositions('[a]:has(> [b]:first-of-type) > [c]')).toBe(false);
    expect(countsPositions('.\\[\\&\\>p\\:first-of-type\\]\\:mt-0 > p:first-of-type')).toBe(false);
  });

  it('resolves nested rules before judging them', () => {
    expect(offendersIn('[a] { & + * { color: red } }', 'nested')).toEqual([ 'nested: [a] + *' ]);
    expect(offendersIn('[a] { & + [b] { color: red } }', 'nested')).toEqual([]);
    expect(offendersIn('[a] ~ * { [b] & { color: red } }', 'nested')).toEqual([
      'nested: [a] ~ *',
      'nested: [b] [a] ~ *',
    ]);
  });

  it('keeps every source sheet cheap', () => {
    // view.css ships next to the bundle, for the view output.
    const offenders = [ ...walk(SRC_ROOT).filter(file => file.endsWith('.css')), join(REPO_ROOT, 'view.css') ]
      .flatMap(file => offendersIn(readFileSync(file, 'utf-8'), relative(REPO_ROOT, file)));

    expect(offenders).toEqual([]);
  });

  it('finds the elements that ask what follows them', () => {
    expect(askedForNext('[r]:has(+ [half]) > [k]')).toEqual([ '[r]' ]);
    expect(askedForNext('[w] > [r]:not(:has(~ [half]))::before')).toEqual([ '[r]:not()::before' ]);
    expect(askedForNext('[r]:has(> [half]) + [k]')).toEqual([]);
  });

  it('lets no element of a long list ask what follows it', () => {
    const asking = walk(SRC_ROOT).filter(file => file.endsWith('.css')).flatMap((file) => {
      const found: string[] = [];

      postcss.parse(readFileSync(file, 'utf-8')).walkRules((rule) => {
        found.push(...resolvedSelectors(rule).flatMap(askedForNext));
      });

      return found;
    });

    expect([ ...new Set(asking) ].sort()).toEqual([ ...FEW_IN_THEIR_PARENT ].sort());
  });

  it('keeps every compiled sibling class cheap', async () => {
    const candidates = new Set(walk(SRC_ROOT)
      .filter(file => CLASS_FILE.test(file) && !TEST_FILE.test(file))
      .flatMap(file => harvest(readFileSync(file, 'utf-8'))));
    const compile = await loadCompiler();

    // Tailwind writes these as sibling rules; the harvest and the check must both see them.
    expect(harvest(`cls('${CANARY}')`)).toEqual([ CANARY ]);
    expect(compile([ CANARY ]).flatMap(css => offendersIn(css, 'tailwind'))).toHaveLength(1);
    expect(compile([ ...candidates ]).flatMap(css => offendersIn(css, 'tailwind'))).toEqual([]);
  });
});
