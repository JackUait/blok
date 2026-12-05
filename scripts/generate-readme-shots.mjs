// Shoots the README's two pictures of the real editor: the stage and the small page in Start.
// Needs a build (`yarn build`) and Playwright's Chromium. Run it by hand after the editor's look changes.
// Usage: node scripts/generate-readme-shots.mjs
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'static/readme');
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

// A block's shot keeps this much clear space around it, so nothing the block paints outside its box is cut.
const PAD = 14;
const BLOCKS = ['heading', 'text', 'callout', 'todo', 'code', 'table'];
// The table keeps 20px free on its right for the add-column control; 382 makes the grid itself 362 wide.
const WIDTHS = { table: 382 };

function serve() {
  const server = createServer((request, response) => {
    const path = join(ROOT, normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname)));

    if (!path.startsWith(ROOT) || !existsSync(path) || !statSync(path).isFile()) {
      response.writeHead(404).end();

      return;
    }

    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(response);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/** One block (or the Start page) alone, on a clear background. */
async function shootBlock(page, origin, name) {
  const width = WIDTHS[name] ?? 360;

  await page.goto(`${origin}/scripts/readme/blocks.html?block=${name}&w=${width}`);
  await page.waitForFunction(() => window.__ready === true);
  await page.waitForTimeout(800);
  await page.mouse.move(2, 2);

  const box = await page.evaluate(() => {
    const top = [...document.querySelectorAll('[data-blok-element]')].filter((holder) => !holder.parentElement.closest('[data-blok-element]'));
    const rects = top.map((holder) => (holder.querySelector('[data-blok-element-content]') ?? holder).getBoundingClientRect()).filter((rect) => rect.height > 0);
    const x = Math.min(...rects.map((rect) => rect.left));
    const y = Math.min(...rects.map((rect) => rect.top));

    return { x, y, width: Math.max(...rects.map((rect) => rect.right)) - x, height: Math.max(...rects.map((rect) => rect.bottom)) - y };
  });
  const clip = { x: box.x - PAD, y: box.y - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 };

  return { clip, buffer: await page.screenshot({ clip, omitBackground: true }) };
}

async function main() {
  if (!existsSync(join(ROOT, 'dist/full.mjs'))) {
    throw new Error('dist/full.mjs is missing: run `yarn build` first');
  }

  mkdirSync(OUT, { recursive: true });

  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();

  try {
    for (const theme of ['light', 'dark']) {
      const blockContext = await browser.newContext({ deviceScaleFactor: 3, viewport: { width: 900, height: 900 }, colorScheme: theme });
      const blockPage = await blockContext.newPage();
      const pictures = {};

      for (const name of BLOCKS) {
        const { clip, buffer } = await shootBlock(blockPage, origin, name);
        // The table is drawn 360 wide like the rest: its grid is 362 of the 382.
        const scale = name === 'table' ? 360 / 362 : 1;

        pictures[name] = { url: `data:image/png;base64,${buffer.toString('base64')}`, width: Math.round(clip.width * scale * 100) / 100 };
      }

      const start = await shootBlock(blockPage, origin, 'start');

      await blockPage.screenshot({ path: join(OUT, `start-page-${theme}.png`), clip: start.clip, omitBackground: true });
      await blockContext.close();

      const stageContext = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 838, height: 1000 } });
      const stagePage = await stageContext.newPage();

      await stagePage.goto(`${origin}/scripts/readme/stage.html`);
      await stagePage.evaluate(([name, shots]) => window.fill(name, shots), [theme, pictures]);
      await stagePage.locator('#shot').screenshot({ path: join(OUT, `stage-${theme}.png`), omitBackground: true });
      await stageContext.close();
      console.log(`shot the stage and the start page, ${theme}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

await main();
