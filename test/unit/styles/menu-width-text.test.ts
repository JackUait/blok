/**
 * A menu has a fixed width, so text that does not fit must wrap or end in "…",
 * never widen the menu. overflow: hidden is not used for the "…": it cuts marks
 * above and below the line (Myanmar, Thai).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf-8');

/** Body of the rule that starts with `selector`, up to its first nested block or end. */
const ruleBody = (css: string, selector: string): string => {
  const start = css.indexOf(`${selector} {`);

  expect(start, `${selector} rule`).toBeGreaterThanOrEqual(0);

  return css.slice(start, css.indexOf('}', start));
};

describe('text in fixed-width menus', () => {
  it('ends a video right-click row label in "…" with overflow-x: clip', () => {
    const body = ruleBody(read('video.css'), '[data-blok-tool="video"] .blok-video-controls__ctx-label');

    expect(body).toMatch(/overflow-x:\s*clip/);
    expect(body).not.toMatch(/overflow:\s*hidden/);
    expect(body).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('wraps the block menu "Last edited" footer instead of widening the menu', () => {
    const body = ruleBody(read('popover-animation.css'), "> [data-blok-item-name='edit-metadata'] > div");

    expect(body).toMatch(/overflow-wrap:\s*anywhere/);
    expect(body).toMatch(/min-width:\s*0/);
  });
});
