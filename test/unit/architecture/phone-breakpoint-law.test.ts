/**
 * What a phone is has one source: MOBILE_SCREEN_BREAKPOINT. A media query cannot read it,
 * so the copies in the stylesheets are compared with it here.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MOBILE_SCREEN_BREAKPOINT } from '../../../src/components/utils/constants';

const SRC = resolve(__dirname, '../../../src');
const SOURCE = 'components/utils/constants.ts';

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(ts|css)$/.test(file) && !/^(playground|stories)\//.test(file))
  .map((file) => [file, readFileSync(join(SRC, file), 'utf8')] as const);

/** Widths near the breakpoint are meant to be it. Others are where one part runs out of room. */
const near = (px: number): boolean => Math.abs(px - MOBILE_SCREEN_BREAKPOINT) <= 10;

const wrongIn = (text: string): string[] => [...text.matchAll(/\((max|min)-width:\s*([\d.]+)px\)/g)]
  .filter(([, side, px]) => near(Number(px)) && Number(px) !== MOBILE_SCREEN_BREAKPOINT + (side === 'min' ? 1 : 0))
  .map(([query]) => query);

describe('phone breakpoint law', () => {
  it('catches a query that is off by one', () => {
    expect(wrongIn('@media (max-width: 649px) {} @media (min-width: 650px) {} @media (max-width: 650px) {} @media (min-width: 651px) {} (max-width: 480px)'))
      .toEqual(['(max-width: 649px)', '(min-width: 650px)']);
  });

  it('every media query near the breakpoint is the breakpoint', () => {
    expect(files.flatMap(([file, text]) => wrongIn(text).map((query) => `${file} ${query}`))).toEqual([]);
  });

  it('TypeScript never compares the window with the number, and declares it once', () => {
    const byHand = files.filter(([file]) => file.endsWith('.ts')).flatMap(([file, text]) =>
      [...text.matchAll(/innerWidth\s*[<>]=?\s*\d+|MOBILE_SCREEN_BREAKPOINT\s*=\s*\d+/g)].map(([found]) => `${file} ${found}`));

    expect(byHand).toEqual([`${SOURCE} MOBILE_SCREEN_BREAKPOINT = ${MOBILE_SCREEN_BREAKPOINT}`]);
  });
});
