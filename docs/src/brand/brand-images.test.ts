import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { faviconSvg, readmeLogoSvg } from './logo-geometry';

// jsdom swaps the global URL class, which node's fileURLToPath rejects.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const png = (bytes: Buffer): PNG => PNG.sync.read(bytes);
const readPng = (file: string): PNG => png(readFileSync(join(repoRoot, file)));

/** The most colourful solid pixel in a region: max(r, g, b) - min(r, g, b). The old mascot was pink and orange noodles. */
const mostColour = (image: PNG, region = { x: 0, y: 0, width: image.width, height: image.height }): number => {
  let most = 0;
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const at = (y * image.width + x) * 4;
      if (image.data[at + 3] < 200) continue;
      const [r, g, b] = [image.data[at], image.data[at + 1], image.data[at + 2]];
      most = Math.max(most, Math.max(r, g, b) - Math.min(r, g, b));
    }
  }
  return most;
};

const alphaAt = (image: PNG, x: number, y: number): number => image.data[(y * image.width + x) * 4 + 3];
const inkPixels = (image: PNG): number => {
  let count = 0;
  for (let at = 3; at < image.data.length; at += 4) if (image.data[at] > 200) count++;
  return count;
};

const ICONS: Array<[string, number, number]> = [
  ...[16, 32, 48, 64, 128, 256].flatMap((size): Array<[string, number, number]> => [
    [`docs/public/favicon-${size}x${size}.png`, size, size],
    [`public/favicon-${size}x${size}.png`, size, size],
  ]),
  ['docs/public/android-chrome-192x192.png', 192, 192],
  ['docs/public/android-chrome-512x512.png', 512, 512],
  ['docs/public/logo-no-sign.png', 128, 128],
  ['public/blok-logo.png', 700, 668],
  ['static/blok.png', 512, 512],
];

describe('the brand pictures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(ICONS)('%s is the new Blok in plain ink on a clear ground', (file, width, height) => {
    const image = readPng(file);
    expect(mostColour(image)).toBeLessThan(40);
    expect([image.width, image.height]).toEqual([width, height]);
    expect(alphaAt(image, 0, 0)).toBe(0);
    expect(inkPixels(image)).toBeGreaterThan(0);
  });

  it.each(['docs/public/favicon.svg', 'public/favicon.svg'])('%s is the generated drawing', (file) => {
    const svg = readFileSync(join(repoRoot, file), 'utf8');
    expect(svg).not.toContain('base64');
    expect(svg).toBe(faviconSvg());
  });

  it('turns the favicon light on a dark browser', () => {
    expect(faviconSvg()).toContain('prefers-color-scheme: dark');
  });

  it.each(['docs/public/favicon.ico', 'public/favicon.ico'])('%s holds the new Blok at 16, 32 and 48', (file) => {
    const ico = readFileSync(join(repoRoot, file));
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const count = ico.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      const image = png(ico.subarray(ico.readUInt32LE(entry + 12), ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8)));
      expect(mostColour(image)).toBeLessThan(40);
      sizes.push(image.width);
    }
    expect(sizes).toEqual([16, 32, 48]);
  });

  it('shows the new logo on the link preview card', () => {
    const card = readPng('docs/public/og-default.png');
    expect([card.width, card.height]).toEqual([1200, 630]);
    // Where the logo sits at the top left, and Blok on the right, past the headline.
    expect(mostColour(card, { x: 80, y: 80, width: 200, height: 90 })).toBeLessThan(40);
    expect(mostColour(card, { x: 760, y: 0, width: 440, height: 600 })).toBeLessThan(40);
  });
});

describe('the playground header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the logo in both themes', () => {
    const html = readFileSync(join(repoRoot, 'index.html'), 'utf8');
    expect(html).toContain('src="/blok-logo-light.svg"');
    expect(html).toContain('src="/blok-logo-dark.svg"');
    expect(html).not.toContain('/blok-mark.png');
  });

  it.each(['light', 'dark'] as const)('serves the generated %s logo', (theme) => {
    expect(readFileSync(join(repoRoot, 'public', `blok-logo-${theme}.svg`), 'utf8')).toBe(readmeLogoSvg(theme));
  });
});
