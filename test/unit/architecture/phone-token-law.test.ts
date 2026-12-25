/**
 * A phone or finger size is a token in src/styles/phone-tokens.css, never a number in a part's own
 * phone rule. Else one part changes and its neighbours do not.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
const SHEET = 'styles/phone-tokens.css';
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(ts|css)$/.test(file) && !/^(playground|stories)\/|fonts\.css$/.test(file) && file !== SHEET)
  .map((file) => [file, readFileSync(join(SRC, file), 'utf8')] as const);

/** 0 and 1px are a reset and a line. A var() fallback is not a size of its own. */
const isByHand = (value: string): boolean =>
  /(?<![\w.-])(?!0(?:px|rem|em)|1px)[\d.]+(?:px|rem|em)\b/.test(value.replace(/var\([^()]*\)/g, ''));

const SIZE = /(?:width|height|-size|^padding.*|^top)$/;

const inStyles = (css: string): string[] => {
  const found: string[] = [];

  postcss.parse(css).walkAtRules('media', (media) => {
    if (/max-width:\s*650px|hover:\s*none|pointer:\s*coarse/.test(media.params)) {
      media.walkDecls(SIZE, ({ prop, value }) => {
        if (isByHand(value)) {
          found.push(`${prop}: ${value}`);
        }
      });
    }
  });

  return found;
};

/** Gaps and paddings are steps of the spacing scale, so only the size classes count. */
const inClasses = (source: string): string[] =>
  [...source.matchAll(/(?<![\w-])mobile:(?:(?:min|max)-)?(?:w|h|size|text|grid-cols)-[^\s'"`]*/g)]
    .map(([name]) => name)
    .filter((name) => /-[1-9.]/.test(name) || isByHand(name));

describe('phone token law', () => {
  it('catches a size written by hand', () => {
    expect(inStyles('@media (max-width: 650px) { a { height: 36px; width: 100%; font-size: max(var(--b, 4px), 16px) } }')).toEqual(['height: 36px', 'font-size: max(var(--b, 4px), 16px)']);
    expect(inStyles('@media (min-width: 651px) { a { height: 28px } } @media (hover: none) { a { height: var(--b) } }')).toEqual([]);
    expect(inClasses('"mobile:h-10 not-mobile:h-9 mobile:w-full mobile:h-(--b) mobile:min-h-0 mobile:grid-cols-[repeat(5,2.5rem)] mobile:gap-2"')).toEqual(['mobile:h-10', 'mobile:grid-cols-[repeat(5,2.5rem)]']);
  });

  it('no part writes a phone or finger size by hand', () => {
    expect(files.flatMap(([file, text]) => (file.endsWith('.css') ? inStyles(text) : inClasses(text)).map((one) => `${file} ${one}`))).toEqual([]);
  });

  it('every token is read by a part', () => {
    const names: string[] = [];

    postcss.parse(readFileSync(join(SRC, SHEET), 'utf8')).walkDecls(/^--/, ({ prop }) => { names.push(prop); });
    const text = files.map(([, one]) => one).join('\n');

    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !new RegExp(`${name}(?![\\w-])`).test(text))).toEqual([]);
  });
});
