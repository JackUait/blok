/**
 * Color token naming law: every Blok color token is a Notion role token or a
 * listed Blok-own token, and every token a part reads exists.
 *
 * Names follow `src/styles/COLOR-TOKENS.md` ("Names"). A color painted from an
 * undeclared token shows nothing and throws nothing, so a missing name is a
 * silent loss. `scripts/blok-own-color-tokens.json` lists the few jobs Notion
 * has no token for, each with its reason.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');

const tracked = (...globs: string[]): string[] => execFileSync('git', ['ls-files', '--', ...globs], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file.length > 0);

const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8');

interface ManifestToken { name: string; tier: string }
interface OwnToken { name: string; reason: string }

const NOTION = new Set(
  (JSON.parse(read('scripts/design-tokens.json')) as ManifestToken[])
    .filter((token) => token.tier === 'blok')
    .map((token) => token.name)
);
const OWN = JSON.parse(read('scripts/blok-own-color-tokens.json')) as OwnToken[];
const OWN_NAMES = new Set(OWN.map((token) => token.name));

/** Tokens that are not colors: geometry, motion, layering and the hover helpers. */
const NOT_COLOR = /^--blok-(gap|radius|menu|panel|space|size|z|font|line-height|duration|ease|indent|block-indent|depth|hover-dir|hover-mult|inline-toolbar-(x|y)|tw-)/;
const COLOR_LITERAL = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|color-mix|light-dark)\(|\b(black|white|currentcolor)\b/i;

const CSS_FILES = tracked('src/**/*.css');
const CODE_FILES = tracked('src/**/*.ts', 'src/**/*.tsx', 'packages/*/src/**/*.ts', 'packages/*/src/**/*.vue');

const declarations = (): Map<string, string[]> => {
  const found = new Map<string, string[]>();

  for (const file of CSS_FILES) {
    for (const match of read(file).matchAll(/(--blok-[a-z0-9-]+)\s*:\s*([^;}]+)/g)) {
      const [, name, value] = match;

      found.set(name, [...(found.get(name) ?? []), value.trim()]);
    }
  }

  return found;
};

/** Names set from code count as declared too: a quoted `'--blok-x'` (setProperty, lookup tables), `--blok-x:` in a style string, Tailwind `[--blok-x:…]`. */
const codeDeclared = (): Set<string> => {
  const names = new Set<string>();

  for (const file of CODE_FILES) {
    const text = read(file);

    for (const match of text.matchAll(/['"`](--blok-[a-z0-9-]+)['"`]/g)) {
      names.add(match[1]);
    }
    for (const match of text.matchAll(/['"`;{\s[](--blok-[a-z0-9-]+)\s*:/g)) {
      names.add(match[1]);
    }
  }

  return names;
};

describe('color token naming law', () => {
  it('declares only Notion role tokens and listed Blok-own tokens as colors', () => {
    const found = declarations();
    const colors = new Set<string>([...NOTION, ...OWN_NAMES]);
    // A token is a color when a value holds a color literal or reads another color token.
    let grew = true;

    while (grew) {
      grew = false;
      for (const [name, values] of found) {
        const isColor = values.some((value) => COLOR_LITERAL.test(value)
          || [...value.matchAll(/var\(\s*(--blok-[a-z0-9-]+)/g)].some((ref) => colors.has(ref[1])));

        if (!colors.has(name) && !NOT_COLOR.test(name) && isColor) {
          colors.add(name);
          grew = true;
        }
      }
    }

    const strays = [...colors]
      .filter((name) => found.has(name) && !NOTION.has(name) && !OWN_NAMES.has(name))
      .sort();

    expect(strays).toEqual([]);
  });

  it('names every Blok-own token by the pattern and gives it a reason', () => {
    const grammar = /^--blok(-(gray|brown|orange|yellow|green|teal|blue|purple|pink|red))?-(text|icon|line|fill|shadow)(-[a-z]+)+$/;
    const bad = OWN.filter((token) => !grammar.test(token.name) || token.reason.trim().length === 0).map((token) => token.name);

    expect(bad).toEqual([]);
  });

  it('reads only tokens that exist', () => {
    const declared = new Set([...declarations().keys(), ...codeDeclared(), ...NOTION, ...OWN_NAMES]);
    const missing = new Set<string>();

    for (const file of [...CSS_FILES, ...CODE_FILES]) {
      // A read with a fallback (`var(--blok-x, …)`) is allowed to be absent.
      const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

      for (const match of code.matchAll(/var\(\s*(--blok-[a-z0-9-]+)\s*\)/g)) {
        if (!declared.has(match[1])) {
          missing.add(`${file}: ${match[1]}`);
        }
      }
    }

    expect([...missing].sort()).toEqual([]);
  });
});
