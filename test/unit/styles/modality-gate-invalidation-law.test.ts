/**
 * The keyboard/mouse switch must restyle only the focused element.
 *
 * input-modality.ts flips `data-blok-modality` on <html> on every key and
 * pointer gesture (the playground flips `data-pg-modality`). Chrome then
 * restyles the elements its invalidation sets name. Measured:
 *
 * - A focus subject must carry `:where([data-blok-focus-mark])`. input-modality.ts
 *   puts that mark on the focused element only. Chrome 157 (Arc) restyles the
 *   whole page for a subject whose only part is `:focus-visible`; Chrome 159
 *   does not. `:where()` keeps the specificity and still names the attribute.
 * - Narrow the rest inside `:not(:not(...))`, which Chrome leaves out of the
 *   set and which keeps the same specificity:
 *   `:where([data-blok-focus-mark]):focus-visible:not(:not(button, [tabindex]))`.
 * - The same subject with a tag, class, id or attribute outside `:not()`
 *   restyles EVERY element that carries it, focused or not.
 * - The attribute inside `:is()`/`:where()` on the subject itself, as in
 *   `.x:focus-visible:where(:root:not([data-blok-modality=pointer]) *)`,
 *   restyles the whole page. Tailwind's `group-*` and `peer-*` do this.
 * - A subject with no focus pseudo-class (`:has()`, a sibling of the focused
 *   one) has no such shortcut: it needs a feature, or it restyles the page.
 *
 * One such rule anywhere is enough, so every sheet and every compiled class is
 * checked.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { __unstable__loadDesignSystem } from '@tailwindcss/node';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');
const SRC_ROOT = join(REPO_ROOT, 'src');
const STYLES_ENTRY = join(SRC_ROOT, 'styles/main.css');
const GATE = 'data-blok-modality';
const PLAYGROUND_GATE = 'data-pg-modality';
const PLAYGROUND_PAGE = join(REPO_ROOT, 'index.html');
const CLASS_FILE = /\.(ts|tsx|vue|html)$/;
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

const subjectOf = (complex: string): string => {
  const compounds = splitTopLevel(complex.trim(), char => /[\s>+~]/.test(char)).filter(part => part !== '');

  return compounds[compounds.length - 1] ?? '';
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

/** Whether Chrome can build a class/id/tag/attribute invalidation set for the compound. */
const hasFeature = (compound: string): boolean => {
  const own = dropFunctional(compound, /:(?:not|has)\(/);
  const outer = dropFunctional(own, /::?[\w-]+\(/);

  const ownFeature = /^[a-zA-Z]/.test(outer) || /(?:^|[^\\])[.#[]/.test(outer);
  const lists = [ ...own.matchAll(/:(?:is|where)\(/g) ];

  return ownFeature || lists.some(({ index }) => {
    const inner = own.slice(index).replace(/^:(?:is|where)\(/, '');
    const body = splitTopLevel(inner, char => char === ')')[0];

    return listItems(body).every(item => hasFeature(subjectOf(item)));
  });
};

/** The compound with its `:not()` groups and pseudo-elements taken out. */
const outsideNot = (compound: string): string =>
  dropFunctional(dropFunctional(compound, /:not\(/), /::[\w-]+\(/).replace(/::[\w-]+/g, '');

const FOCUS_ONLY = /^(?::focus(?:-visible)?)+$/;
const FOCUS_MARK = ':where([data-blok-focus-mark])';
const TOP_LEVEL_FOCUS = /:focus(?:-visible)?(?![-\w(])/;

/** Why a selector would restyle more than the focused element on a modality switch, or null. */
const isGated = (text: string): boolean => text.includes(GATE) || text.includes(PLAYGROUND_GATE);

const whyWholePage = (complex: string): string | null => {
  if (!isGated(complex)) {
    return null;
  }
  const subject = subjectOf(complex);

  if (isGated(subject)) {
    return 'gate inside the subject';
  }
  const bare = outsideNot(subject);

  if (!TOP_LEVEL_FOCUS.test(dropFunctional(bare, /::?[\w-]+\(/))) {
    return hasFeature(subject) ? null : 'featureless subject';
  }
  if (!bare.includes(FOCUS_MARK)) {
    return `focus subject without ${FOCUS_MARK}`;
  }

  return FOCUS_ONLY.test(bare.replace(FOCUS_MARK, '')) ? null : 'focus subject with more than :focus-visible: move the rest into :not(:not(...))';
};

const offendersIn = (css: string, label: string): string[] => {
  const found: string[] = [];

  postcss.parse(css).walkRules((rule) => {
    for (const item of listItems(rule.selector)) {
      const why = whyWholePage(item);

      if (why !== null) {
        found.push(`${label}: ${why}: ${item}`);
      }
    }
  });

  return found;
};

const loadCompiler = async (): Promise<(candidates: string[]) => string[]> => {
  const design = await __unstable__loadDesignSystem(readFileSync(STYLES_ENTRY, 'utf-8'), { base: dirname(STYLES_ENTRY) });

  return candidates => design.candidatesToCss(candidates).filter((css): css is string => css !== null);
};

describe('modality gate invalidation law', () => {
  it('tells a whole-page selector from a cheap one', () => {
    const gate = `:root:not([${GATE}="pointer"])`;
    const MARK = ':where([data-blok-focus-mark])';

    expect(whyWholePage(`.x:focus-visible:where(${gate} *)`)).toBe('gate inside the subject');
    expect(whyWholePage(`.x:is(:where(${gate}) :where(.group):focus-visible *)`)).toBe('gate inside the subject');
    expect(whyWholePage(`:root[${GATE}="pointer"] [data-blok-interface] ${MARK}:is(:focus, *):focus-visible`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`:where(${gate}) ${MARK}.x:focus-visible`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`:where(${gate}) button[data-x]${MARK}:focus-visible`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`:root[${GATE}="pointer"] [data-blok-interface] ${MARK}:is(a, button, [tabindex]):focus-visible:not(:is(input, textarea))`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`html[data-pg-modality="keyboard"] .x${MARK}:focus-visible::-webkit-slider-thumb`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`:where(${gate}) .x:has(.y:focus-visible)`)).toBeNull();
    expect(whyWholePage(`:where(${gate}) :has(.y:focus-visible)`)).toBe('featureless subject');
    expect(whyWholePage(`:where(${gate}) .x:focus-visible ~ .y`)).toBeNull();
    expect(whyWholePage(`:where(${gate}) .x:focus-visible ~ ${MARK}:focus-visible`)).toBeNull();
    expect(whyWholePage(`:where(${gate}) ${MARK}:focus-visible:not(:not(.x))`)).toBeNull();
    expect(whyWholePage(`:where(${gate}) [data-y] > ${MARK}:focus-visible:not(:not(button[data-x]))`)).toBeNull();
    expect(whyWholePage(`:root[${GATE}="pointer"] [data-blok-interface] ${MARK}:focus-visible:not(:not(a, button, [tabindex])):not(:is(input, textarea))`)).toBeNull();
    expect(whyWholePage(`html[data-pg-modality="keyboard"] ${MARK}:focus-visible:not(:not(.x))::-webkit-slider-thumb`)).toBeNull();
    expect(whyWholePage(`:root[${GATE}="pointer"] [data-blok-interface] ${MARK}:focus-visible:not(:is(input, textarea))`)).toBeNull();
    expect(whyWholePage(`html[data-pg-modality="pointer"] ${MARK}:focus-visible`)).toBeNull();
    expect(whyWholePage(`:where(${gate}) :focus-visible:not(:not(.x))`)).toBe(`focus subject without ${MARK}`);
    expect(whyWholePage(`html[data-pg-modality="pointer"] :focus-visible`)).toBe(`focus subject without ${MARK}`);
    expect(whyWholePage(`:where(${gate}) .x:focus-visible ~ :focus-visible`)).toBe(`focus subject without ${MARK}`);
    expect(whyWholePage(`:where(${gate}) ${MARK}.x:focus-visible`)).toBe('focus subject with more than :focus-visible: move the rest into :not(:not(...))');
    expect(whyWholePage(`:root:not([${GATE}="pointer"]) [data-blok-keyboard-navigated] [data-blok-popover-item][data-blok-focused='true']`)).toBeNull();
    expect(whyWholePage('.x:focus-visible')).toBeNull();
  });

  it('keeps every source sheet off the whole page', () => {
    const offenders = walk(SRC_ROOT)
      .filter(file => file.endsWith('.css'))
      .flatMap(file => offendersIn(readFileSync(file, 'utf-8'), relative(REPO_ROOT, file)));

    expect(offenders).toEqual([]);
  });

  it('keeps the playground page off the whole page', () => {
    const styles = [ ...readFileSync(PLAYGROUND_PAGE, 'utf-8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g) ].map(([ , css ]) => css);

    expect(styles.length).toBeGreaterThan(0);
    expect(styles.flatMap(css => offendersIn(css, 'index.html'))).toEqual([]);
  });

  it('keeps every compiled focus-visible class off the whole page', async () => {
    const candidates = new Set(walk(SRC_ROOT)
      .filter(file => CLASS_FILE.test(file) && !TEST_FILE.test(file))
      .flatMap(file => [ ...readFileSync(file, 'utf-8').matchAll(/[^\s'"`]*focus-visible(?:\/[\w-]+)?:[^\s'"`]*/g) ].map(([ token ]) => token)));
    const compile = await loadCompiler();
    const compiled = compile([ ...candidates ]);

    // The harvest must reach Tailwind's output, or this case checks nothing.
    expect(compiled.some(css => css.includes(GATE))).toBe(true);
    expect(compiled.flatMap(css => offendersIn(css, 'tailwind'))).toEqual([]);
  });
});
