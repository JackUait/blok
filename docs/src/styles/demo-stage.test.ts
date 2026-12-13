import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'blocks-pages.css'), 'utf8');

/**
 * The demo card's height with the welcome document loaded, measured in Chrome at each width.
 * Change these with the welcome blocks in EditorWrapper.tsx.
 */
const LOADED: [width: number, height: number][] = [
  [320, 808], [360, 729], [420, 681], [480, 657], [540, 657], [600, 633], [768, 633], [1440, 633], [1920, 633],
];

/** The stage height the stylesheet sets at a width: the last matching max-width rule wins. */
const stageAt = (width: number): number => {
  let value = Number(/\.dm-stage \{[^}]*--dm-stage-h:\s*(\d+)px/.exec(CSS)?.[1]);
  for (const [, max, h] of CSS.matchAll(/@media \(max-width: (\d+)px\) \{ \.dm-stage \{ --dm-stage-h: (\d+)px; \} \}/g)) {
    if (width <= Number(max)) value = Number(h);
  }
  return value;
};

// While the editor loads, the card already has the height it will have once loaded, so nothing below moves.
describe('the demo editor card', () => {
  it.each(LOADED)('is never shorter at %ipx than the loaded editor', (width, height) => {
    expect(stageAt(width)).toBeGreaterThanOrEqual(height);
  });

  it('lets the loading card fill the same height', () => {
    expect(CSS).toMatch(/\.dm-stage \{[^}]*min-height: max\(60vh, var\(--dm-stage-h\)\)/);
    expect(CSS).toMatch(/\.dm-load \{[^}]*min-height: calc\(var\(--dm-stage-h\) - 72px\)/);
  });

  // His rig draws an outlined body. Like the logo, the loader fills it, so he stays solid as he moves.
  it('keeps the loading Blok filled, with his eyes cut out of the body', () => {
    expect(CSS).toMatch(/\.dm-load-blok \[data-blok-character-part="body"\] rect \{[^}]*fill: currentColor/);
    expect(CSS).toMatch(/\.dm-load-blok \[data-blok-character-ink\] \{[^}]*visibility: hidden/);
  });
});
