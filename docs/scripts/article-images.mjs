#!/usr/bin/env node
// Makes the served variants of one docs screenshot from a lossless source:
// 1920, 2560 and 3840 wide (16:10), each as AVIF, WebP and JPEG.
//
//   node docs/scripts/article-images.mjs <source.png> <out-base>
//   e.g. node docs/scripts/article-images.mjs raw/blok.png docs/public/articles/my-article/blok
//
// Needs avifenc and cwebp (brew install libavif webp) and macOS sips. They are local tools:
// the variants are committed, CI never runs this.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const WIDTHS = [1920, 2560, 3840];

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

const sizeOf = (file) => {
  const out = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]);
  return [Number(/pixelWidth: (\d+)/.exec(out)[1]), Number(/pixelHeight: (\d+)/.exec(out)[1])];
};

const [source, outBase] = process.argv.slice(2);
if (!source || !outBase) {
  console.error('usage: node docs/scripts/article-images.mjs <source.png> <out-base>');
  process.exit(1);
}

const [w, h] = sizeOf(source);
// 4K must be real pixels, not an upscale; 16:10 keeps every variant the same shape as the reserved box.
if (w < 3840) throw new Error(`${source} is ${w}px wide; the 4K variant needs a source at least 3840px wide`);
if (w * 10 !== h * 16) throw new Error(`${source} is ${w}x${h}; screenshots must be exactly 16:10`);

const tmp = mkdtempSync(join(tmpdir(), 'article-images-'));
try {
  for (const width of WIDTHS) {
    const height = (width * 10) / 16;
    const png = join(tmp, `${width}.png`);
    run('sips', ['-s', 'format', 'png', '--resampleHeightWidth', String(height), String(width), source, '--out', png]);
    run('avifenc', ['-q', '60', '-s', '4', png, `${outBase}-${width}.avif`]);
    run('cwebp', ['-q', '82', '-m', '6', png, '-o', `${outBase}-${width}.webp`]);
    run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', png, '--out', `${outBase}-${width}.jpg`]);
    const kb = (ext) => Math.round(statSync(`${outBase}-${width}.${ext}`).size / 1024);
    console.log(`${outBase}-${width}: avif ${kb('avif')}K, webp ${kb('webp')}K, jpg ${kb('jpg')}K`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
