import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf-8');
const resizeCueCss = readFileSync(resolve(__dirname, '../../../src/styles/resize-cue.css'), 'utf-8');
const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf-8');
const sampler = readFileSync(resolve(__dirname, '../../../src/tools/image/tone-sampler.ts'), 'utf-8');

/** The body of the first top-level block whose selector is exactly `selector`. */
const block = (selector: string): string =>
  notion.slice(notion.indexOf(`${selector} {`)).match(/\{([^}]*)\}/)?.[1] ?? '';

const value = (body: string, token: string): string | undefined =>
  body.match(new RegExp(`${token}:\\s*([^;]+);`))?.[1].trim();

describe('image chrome tokens', () => {
  it('draws the resize handle pill from the shared resize-cue tokens', () => {
    expect(resizeCueCss).toMatch(/\[data-role="resize-handle"\]::after \{[^}]*background: var\(--blok-embed-block-resizer-inner-bg\)/);
  });

  it('has no ring or size-label tokens: the picture has neither', () => {
    expect(css).not.toMatch(/--blok-image-(?:frame-ring|readout)/);
  });
});

describe('paper and graphite tones', () => {
  it('add no root tokens: view.css keeps every root token, and a view has no chrome', () => {
    expect(css).not.toMatch(/--blok-image-(?:paper|graphite)-/);
    expect(css).not.toContain('--blok-image-handle-ink');
  });

  it('put a paper area in the light scope and a graphite one in the dark scope', () => {
    expect(sampler).toContain("el.setAttribute(DATA_ATTR.themeScope, tone === 'paper' ? 'light' : 'dark');");
  });

  it('the cards are #ffffff and #252525, matching PAPER and GRAPHITE in tone.ts', () => {
    expect(value(block(':where([data-blok-theme-scope="light"])'), '--blok-popover-fill')).toBe('#fff');
    expect(value(block(':where([data-blok-theme-scope="dark"])'), '--blok-popover-fill')).toBe('#252525');
  });

  it.each(['light', 'dark'])('the %s scope paints the controls in a gray ink, none of them blue', (scope) => {
    const ink = value(block(`:where([data-blok-theme-scope="${scope}"])`), '--blok-text-soft') ?? '';
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(ink.slice(at, at + 2), 16));

    expect(ink).toMatch(/^#[0-9a-f]{6}$/);
    expect(b - Math.max(r, g)).toBeLessThanOrEqual(0);
  });
});
