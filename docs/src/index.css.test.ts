import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(DOCS_ROOT, 'src/index.css'), 'utf8');

/**
 * The site's chrome font is self-hosted. A remote `@import` inside the bundled
 * stylesheet costs an extra DNS + TLS + round trip that the browser can only
 * start after it has parsed the stylesheet, and none of the font files end up
 * in the build output where a preload could reach them.
 */
describe('index.css font loading', () => {
  it('pulls no stylesheet or asset from a third-party origin', () => {
    const remoteRefs = [...CSS.matchAll(/url\(\s*["']?(https?:)?\/\/[^)]+\)/g)].map(
      (match) => match[0],
    );

    expect(remoteRefs).toEqual([]);
  });

  // System fonts paint at once, and a page never shifts when a font file lands.
  it('loads no font files', () => {
    expect(CSS).not.toContain('@font-face');
    expect(CSS).toMatch(/--font-sans:\s*system-ui/);
    expect(CSS).toMatch(/--font-display:\s*system-ui/);
    expect(CSS).toMatch(/--font-mono:\s*ui-monospace/);
  });
});

const block = (selector: string): string => {
  const start = CSS.indexOf(`\n${selector} {`);

  return CSS.slice(start, CSS.indexOf('\n}', start));
};

describe('index.css palette', () => {
  it('puts ink on a white sheet in the light theme', () => {
    const root = block(':root');

    expect(root).toContain('--background: #ffffff;');
    expect(root).toContain('--foreground: #1f2328;');
    expect(root).toContain('--ground: #f6f5f3;');
    expect(root).toContain('--line-strong: #d0cdc8;');
  });

  it('puts light ink on a near-black sheet in the dark theme', () => {
    const dark = block('.dark');

    expect(dark).toContain('--background: #121212;');
    expect(dark).toContain('--foreground: #e6e6e6;');
    expect(dark).toContain('--raised: #242424;');
  });

  it('gives every hue a base, an ink and a wash in both themes', () => {
    for (const hue of ['honey', 'tang', 'berry', 'orchid', 'iris', 'sky', 'lagoon', 'fern']) {
      for (const theme of [':root', '.dark']) {
        expect(block(theme)).toMatch(new RegExp(`--${hue}: #`));
        expect(block(theme)).toMatch(new RegExp(`--${hue}-i: #`));
        expect(block(theme)).toMatch(new RegExp(`--${hue}-w: #`));
      }
    }
  });

  it('keeps the main button yellow with dark ink in both themes', () => {
    expect(block(':root')).toContain('--main: #ffcf33;');
    expect(block(':root')).toContain('--main-ink: #1f2328;');
    expect(block('.dark')).not.toContain('--main:');
    expect(block('.dark')).not.toContain('--main-ink:');
  });
});
