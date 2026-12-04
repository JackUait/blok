/**
 * A control's corner comes from its height (corner rule 3: up to 20 → 4, 21–34 → 6).
 * A height from `line-height: normal` follows the OS font: 21px on macOS, 20px on Linux.
 * These controls pin their height, so their 6 corner holds on every OS.
 * jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
const database = strip(readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8'));

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every declaration of `name` in top-level rules whose selector list holds exactly `selector`. */
const declared = (selector: string, name: string): string[] =>
  [...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .flatMap((rule) => [...rule[2].matchAll(new RegExp(`(?:^|[;\\s])${escape(name)} ?: ?([^;]+);`, 'g'))].map((m) => m[1].trim()));

describe('database controls with a 6 corner have a font-independent height', () => {
  // 2px padding above and below a 17px line: 21px, the macOS height, so the corner stays 6.
  it.each([
    '[data-blok-database-starter-preview-tabs] > span',
    '[data-blok-database-drawer-props-toggle]',
    '[data-blok-database-drawer-hidden-props]',
  ])('%s pins its line at 17px', (selector) => {
    expect(declared(selector, 'line-height')).toEqual(['17px']);
    expect(declared(selector, 'border-radius')).toEqual(['var(--blok-radius-control)']);
  });
});
