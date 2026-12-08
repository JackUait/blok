import { createHash } from 'node:crypto';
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
    [`docs/public/brand/favicon-${size}x${size}.png`, size, size],
    [`public/favicon-${size}x${size}.png`, size, size],
  ]),
  ['docs/public/brand/android-chrome-192x192.png', 192, 192],
  ['docs/public/brand/android-chrome-512x512.png', 512, 512],
  ['docs/public/brand/blok.png', 128, 128],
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

  it.each(['docs/public/brand/favicon.svg', 'public/favicon.svg'])('%s is the generated drawing', (file) => {
    const svg = readFileSync(join(repoRoot, file), 'utf8');
    expect(svg).not.toContain('base64');
    expect(svg).toBe(faviconSvg());
  });

  it('turns the favicon light on a dark browser', () => {
    expect(faviconSvg()).toContain('prefers-color-scheme: dark');
  });

  it.each(['docs/public/brand/favicon.ico', 'public/favicon.ico'])('%s holds the new Blok at 16, 32 and 48', (file) => {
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
    const card = readPng('docs/public/brand/og.png');
    expect([card.width, card.height]).toEqual([1200, 630]);
    // Where the logo sits at the top left, and Blok on the right, past the headline.
    expect(mostColour(card, { x: 80, y: 80, width: 200, height: 90 })).toBeLessThan(40);
    expect(mostColour(card, { x: 760, y: 0, width: 440, height: 600 })).toBeLessThan(40);
  });
});

// Archived docs load these from the site root, not from their own folder.
// A new picture under one of these names would show up in every old version.
const LEGACY_ROOT_FILES: Array<[string, string]> = [
  ['favicon.ico', '45179d6175a1a4b6583d9f9382b7faafdd3b601f'],
  ['favicon.svg', '4db2292de8669509976b33a34cb1394482dd2863'],
  ['favicon-16x16.png', '0ef868e6866d045259dc3dc187bd6e59880c3a83'],
  ['favicon-32x32.png', 'adc9efe607ede9b945904c6c05b408e53053b32d'],
  ['favicon-48x48.png', 'a26a6919c54441c91bf0f9f3f3da1bf1d21d839c'],
  ['favicon-64x64.png', 'aa9ffa886a346f7f81af1dea0161c107d0a28448'],
  ['favicon-128x128.png', '09e1a22e293de2c1a145ba011ed52bc57b95d4b1'],
  ['favicon-256x256.png', 'c732016b532716f62ed5ae2caad8404cd3b0e705'],
  ['android-chrome-192x192.png', 'c2821b49775b6c1559b0da1fd55be38965e8fba0'],
  ['android-chrome-512x512.png', '5ec1b4cdf167d35b500d3fe75cc1e413f3f96069'],
  ['logo-no-sign.png', '669771e0165066ec36e171051cee9ea4cccc8ed3'],
  ['og-default.png', 'daf944d4e98d92028366199e0c91f6e76b303b09'],
  ['site.webmanifest', 'b6ad01928b8f985fc495fb5536b742018ccf6338'],
  ['mascot.png', '8b0947c9271f866005b8246da8dad3a3ee7c6464'],
  ['logo-wordmark.png', '71d688a859c982b2a7209893ffc08ebb672e96a3'],
];

/** The id git gives a file's bytes. */
const blobId = (bytes: Buffer): string =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

describe('the pictures older docs load from the site root', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(LEGACY_ROOT_FILES)('docs/public/%s keeps the old picture', (file, id) => {
    expect(blobId(readFileSync(join(repoRoot, 'docs', 'public', file)))).toBe(id);
  });

  it('points the current docs at the new pictures', () => {
    const root = readFileSync(join(repoRoot, 'docs', 'src', 'root.tsx'), 'utf8');
    const hrefs = [...root.matchAll(/href: '(\/[^']+\.(?:png|ico|svg|webmanifest))'/g)].map((match) => match[1]);
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) expect(href).toMatch(/^\/brand\//);
    expect(readFileSync(join(repoRoot, 'docs', 'src', 'components', 'home', 'Features.tsx'), 'utf8')).toContain('src="/brand/blok.png"');
    expect(readFileSync(join(repoRoot, 'docs', 'src', 'seo', 'route-metadata.ts'), 'utf8')).toContain('/brand/og.png');
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'docs', 'public', 'brand', 'site.webmanifest'), 'utf8')) as { icons: Array<{ src: string }> };
    for (const icon of manifest.icons) expect(icon.src).toMatch(/^\/brand\//);
  });
});

describe('the playground header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Blok on the home tile', () => {
    const html = readFileSync(join(repoRoot, 'index.html'), 'utf8');
    const tile = html.match(/<a class="playground-wordmark[^"]*"[\s\S]*?<\/a>/)?.[0] ?? '';
    expect(tile).toContain('data-blok-character-part="body"');
    expect(html).not.toContain('/blok-mark.png');
  });

  it.each(['light', 'dark'] as const)('serves the generated %s logo', (theme) => {
    expect(readFileSync(join(repoRoot, 'public', `blok-logo-${theme}.svg`), 'utf8')).toBe(readmeLogoSvg(theme));
  });
});
