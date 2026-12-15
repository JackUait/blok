import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Notion's hover function (COLOR-TOKENS.md, "Hover and press"). jsdom has no CSS, so these read the source.
const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8');

/** The body of the first rule whose selector list is exactly `selector`. */
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);

  return start === -1 ? '' : css.slice(start, css.indexOf('}', start));
};

/** White text keeps 4.5:1 on this fill, so a dark hover lightens at most 2.5. */
const capped = (token: string, step: number): string =>
  `hsl(from var(${token}) h s calc(l + min(var(--blok-hover-dir) * var(--blok-hover-mult) * ${step}, 2.5)) / alpha)`;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('hover function: a control with its own solid fill', () => {
  const find = read('find.css');

  it('moves the find bar primary button 5 lightness steps on hover, from its own fill', () => {
    expect(rule(find, '[data-blok-find-primary]')).toContain('background: var(--blok-blue-fill-button);');
    expect(rule(find, '[data-blok-find-primary]:hover:not(:disabled)')).toContain(`background: ${capped('--blok-blue-fill-button', 5)};`);
  });

  it('moves it 10 steps on press', () => {
    expect(rule(find, '[data-blok-find-primary]:active:not(:disabled)')).toContain(`background: ${capped('--blok-blue-fill-button', 10)};`);
  });
});
