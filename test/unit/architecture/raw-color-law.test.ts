/**
 * Raw color law: a part takes its color from a token, never from a literal.
 *
 * A hex, rgb(), hsl() or oklch() color written outside the token sheets skips
 * the light, dark and high contrast values, so it breaks in some theme. Pick a
 * token instead: `src/styles/COLOR-TOKENS.md` says how. A relative color built
 * from a token (`hsl(from var(--blok-x) h s calc(l + 5))`) is not raw.
 *
 * Scans CSS declaration values and Tailwind class strings in TS. Today's
 * literals are a budget per file. It only goes down: a file that loses a
 * literal must lower its number here, and a new literal fails.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');

const tracked = (...globs: string[]): string[] => execFileSync('git', ['ls-files', '--', ...globs], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file.length > 0);

/** Where the color values themselves live. Each says why it may hold literals. */
const TOKEN_SHEETS: Record<string, string> = {
  'src/styles/colors.css': 'the --blok-* color tokens',
  'src/styles/high-contrast/askai.css': 'generated high-contrast twins of component color tokens',
  'src/styles/high-contrast/block-preview.css': 'generated high-contrast twins of component color tokens',
  'src/styles/high-contrast/database.css': 'generated high-contrast twins of component color tokens',
  'src/styles/high-contrast/main.css': 'generated high-contrast twins of component color tokens',
  'src/styles/high-contrast/media.css': 'generated high-contrast twins of component color tokens',
  'src/styles/high-contrast/presence.css': 'generated high-contrast twins of component color tokens',
  'src/styles/notion-colors.css': 'generated Notion color tokens',
  'src/styles/colors-contrast.css': 'generated high-contrast values of the colors.css tokens',
  'src/styles/database-contrast.css': 'generated high-contrast values of the database.css palette tokens',
  'src/styles/tokens.css': 'Tailwind @theme tokens',
};

/** Today's raw literals per file. Lower a number when you remove one; never raise it. */
const RAW_COLOR_BUDGET: Record<string, number> = {
  'src/playground/history-drawer.css': 24,
  'src/playground/history-panels.css': 18,
  'src/playground/page-tree.css': 6,
  'src/playground/playground.css': 12,
  'src/styles/ask-ai-menu.css': 4,
  'src/styles/assistant.css': 6,
  'src/styles/audio.css': 8,
  'src/styles/block-preview.css': 5,
  'src/styles/bookmark.css': 13,
  'src/styles/database.css': 575,
  'src/styles/embed.css': 1,
  'src/styles/emoji-picker.css': 1,
  'src/styles/file.css': 64,
  'src/styles/find.css': 3,
  'src/styles/highlight-fallback.css': 3,
  'src/styles/image.css': 16,
  'src/styles/link-picker.css': 2,
  'src/styles/media-empty.css': 6,
  'src/styles/notifier-card.css': 44,
  'src/styles/page-title.css': 22,
  'src/styles/popover-animation.css': 2,
  'src/styles/presence.css': 3,
  'src/tools/image/alt-popover.css': 3,
  'src/tools/image/darkroom/darkroom.css': 33,
  'src/tools/image/darkroom/markup-editor.css': 6,
  'src/tools/image/darkroom/markup-panel.css': 25,
  'src/components/utils/notifier/draw.ts': 7,
  'src/components/utils/notifier/dust.ts': 1,
};

const RAW = /(?<![\w&-])#[0-9a-fA-F]{3,8}(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab)\((?!\s*from\b)/g;

/** `url(...)`, quoted or not: a color drawn inside an image is not a CSS color. */
const URL = /url\(\s*(['"])[\s\S]*?\1\s*\)|url\([^)'"]*\)/g;

const blank = (match: string): string => match.replace(/[^\n]/g, ' ');

const stripCssComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, blank);

const stripTsComments = (source: string): string => source
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (match, lead: string) => lead + blank(match.slice(lead.length)));

/** Only declaration bodies: selectors like `#id` and `url(#x)` in a selector are not colors. */
const cssCount = (source: string): number => [...stripCssComments(source).matchAll(/\{([^{}]*)\}/g)]
  .reduce((sum, [, body]) => sum + [...body.replace(URL, '').matchAll(RAW)].length, 0);

/** Tailwind arbitrary values in string literals, e.g. `bg-[#fff]` or `[--x:rgba(0,0,0,.1)]`. */
const tsCount = (source: string): number => [...stripTsComments(source).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)]
  .flatMap(([, , text]) => text.split(/\s+/))
  .filter((word) => word.includes('[') && new RegExp(RAW.source).test(word))
  .length;

const isStory = (file: string): boolean => file.startsWith('src/stories/') || file.includes('.stories.');

const counts = (): Record<string, number> => {
  const css = tracked('src/**/*.css')
    .filter((file) => !(file in TOKEN_SHEETS))
    .map((file) => [file, cssCount(readFileSync(resolve(ROOT, file), 'utf8'))] as const);
  const ts = tracked('src/**/*.ts')
    .filter((file) => !isStory(file))
    .map((file) => [file, tsCount(readFileSync(resolve(ROOT, file), 'utf8'))] as const);

  return Object.fromEntries([...css, ...ts].filter(([, count]) => count > 0));
};

describe('Raw color law: colors come from tokens, not literals', () => {
  const found = counts();

  it('the token sheets exist', () => {
    expect(Object.keys(TOKEN_SHEETS).filter((file) => tracked(file).length === 0)).toEqual([]);
  });

  it('finds the literals (the scan is not silently empty)', () => {
    expect(Object.keys(found).length).toBeGreaterThan(10);
  });

  it('adds no raw color: each file stays within its budget', () => {
    const over = Object.entries(found)
      .filter(([file, count]) => count > (RAW_COLOR_BUDGET[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} raw colors, budget ${RAW_COLOR_BUDGET[file] ?? 0}`);

    expect(over, 'Use a color token (src/styles/COLOR-TOKENS.md), not a literal').toEqual([]);
  });

  it('the budget only gets smaller: lower a number when you remove a literal', () => {
    const under = Object.entries(RAW_COLOR_BUDGET)
      .filter(([file, budget]) => (found[file] ?? 0) < budget)
      .map(([file, budget]) => `${file}: ${found[file] ?? 0} raw colors, budget ${budget}`);

    expect(under).toEqual([]);
  });
});
