import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sheet = readFileSync(resolve(__dirname, '../../../../src/styles/phone-tokens.css'), 'utf-8');

/** The stylesheet with the value of each phone and finger token written in, and half differences worked out. */
export const withPhoneTokens = (css: string): string => css
  .replace(/var\((--blok-(?:phone|touch)-[\w-]+)\)/g, (whole, name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(sheet)?.[1] ?? whole)
  .replace(/calc\(\((\d+)px - (\d+)px\) \/ 2\)/g, (_whole, outer: string, inner: string) => `${(Number(outer) - Number(inner)) / 2}px`);
