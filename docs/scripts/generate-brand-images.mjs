// Draws every raster brand picture from the logo drawing: favicons, app icons,
// sample images and the link preview card. Run it after changing logo-geometry.ts.
// Usage: node docs/scripts/generate-brand-images.mjs   (node 24, from the repo; needs Playwright's Chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { faviconSvg, markSvg, readmeLogoSvg } from '../src/brand/logo-geometry.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const docsPublic = join(repoRoot, 'docs', 'public');
// Not docs/public itself: archived docs load the old pictures from the root under the old names.
const docsBrand = join(docsPublic, 'brand');
const playgroundPublic = join(repoRoot, 'public');
const INK = '#1f2328';
const FAVICON_SIZES = [16, 32, 48, 64, 128, 256];
const ICO_SIZES = [16, 32, 48];

// Animations off: a still picture must catch him with open eyes.
const still = (svg) => svg.replace(/<style>.*?<\/style>/s, '');

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

const shoot = async (html, width, height) => {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;background:transparent}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } });
};

const sized = (svg, width, height) => svg.replace('<svg ', `<svg style="display:block;width:${width}px;height:${height}px" `);

// 16px is too small for his doodle.
const mark = (size) => shoot(sized(markSvg(INK, { doodle: size > 16 }), size, size), size, size);

/** The word with Blok as its o, centred, `share` of the width across. */
const word = (width, height, share) => {
  const svg = still(readmeLogoSvg('light')).replace(/ width="[^"]*" height="[^"]*"/, '');
  return shoot(
    `<div style="display:flex;align-items:center;justify-content:center;width:${width}px;height:${height}px">${sized(svg, Math.round(width * share), Math.round((width * share * 919) / 2130))}</div>`,
    width,
    height,
  );
};

/** PNG images packed in an .ico, which browsers and Windows read as is. */
const ico = (images) => {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    // 0 means 256 in an .ico entry.
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
};

const font = readFileSync(join(docsPublic, 'fonts', 'plus-jakarta-sans-latin.woff2')).toString('base64');
const card = async () => {
  await page.setViewportSize({ width: 1200, height: 630 });
  const logo = still(readmeLogoSvg('light')).replace(/ width="[^"]*" height="[^"]*"/, '');
  await page.setContent(`<!doctype html><html><head><style>
    @font-face{font-family:Jakarta;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:200 800}
    html,body{margin:0}
    body{width:1200px;height:630px;position:relative;overflow:hidden;background:#fff;font-family:Jakarta,sans-serif}
    .glow{position:absolute;left:665px;top:5px;width:620px;height:620px;border-radius:50%;background:radial-gradient(closest-side,#fdeef1,#fff)}
    .logo{position:absolute;left:88px;top:92px;width:176px}
    h1{position:absolute;left:88px;top:250px;margin:0;font-size:64px;font-weight:800;line-height:1.08;letter-spacing:-.5px;color:#1f2328}
    h1 span{background:linear-gradient(90deg,#e94e7a,#e68019);-webkit-background-clip:text;color:transparent}
    p{position:absolute;left:88px;top:408px;margin:0;font-size:26px;line-height:1.35;font-weight:500;color:#5c5c5c}
    .site{top:533px;line-height:normal;font-size:24px;font-weight:600;color:#333}
    .mark{position:absolute;left:830px;top:170px;width:290px;height:290px}
    .bar{position:absolute;left:0;bottom:0;width:100%;height:10px;background:linear-gradient(90deg,#e94e7a,#e68019)}
  </style></head><body>
    <div class="glow"></div>
    ${logo.replace('<svg ', '<svg class="logo" ')}
    <h1>Build beautiful<br><span>block-based editors</span></h1>
    <p>The headless block editor for<br>React, Vue, Svelte, Solid and Angular.</p>
    <p class="site">blokeditor.com</p>
    ${markSvg(INK).replace('<svg ', '<svg class="mark" ')}
    <div class="bar"></div>
  </body></html>`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } });
};

const write = (dir, name, bytes) => {
  writeFileSync(join(dir, name), bytes);
  console.log(`wrote ${join(dir, name)}`);
};

const marks = new Map();
for (const size of [...FAVICON_SIZES, 192, 512]) marks.set(size, await mark(size));

for (const dir of [docsBrand, playgroundPublic]) {
  for (const size of FAVICON_SIZES) write(dir, `favicon-${size}x${size}.png`, marks.get(size));
  write(dir, 'favicon.ico', ico(ICO_SIZES.map((size) => ({ size, png: marks.get(size) }))));
  write(dir, 'favicon.svg', faviconSvg());
}
write(docsBrand, 'android-chrome-192x192.png', marks.get(192));
write(docsBrand, 'android-chrome-512x512.png', marks.get(512));
write(docsBrand, 'blok.png', marks.get(128));
write(docsBrand, 'og.png', await card());
write(playgroundPublic, 'blok-logo.png', await word(700, 668, 0.86));
for (const theme of ['light', 'dark']) write(playgroundPublic, `blok-logo-${theme}.svg`, readmeLogoSvg(theme));
write(join(repoRoot, 'static'), 'blok.png', await word(512, 512, 0.86));

await browser.close();
