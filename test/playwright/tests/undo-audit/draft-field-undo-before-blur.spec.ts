import type { OutputData } from '@/types';

import { expect, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { mountExact, pause, REDO, snapshotExact, UNDO } from '../helpers/undo-exactness';

/**
 * Media fields save on blur. Cmd+Z typed in one before it blurs must take back
 * that typing, not an older edit, and redo must bring the typing back.
 */

type Block = OutputData['blocks'][number];

const OUT: Block = { id: 'out', type: 'paragraph', data: { text: 'outside' } };
const SAMPLES = 'http://localhost:4444/public/samples';

const FIELDS: Array<{ name: string; block: Block; sel: string; key: string }> = [
  { name: 'video caption', block: { id: 'm', type: 'video', data: { url: `${SAMPLES}/big-buck-bunny.mp4`, captionVisible: true } }, sel: '[data-role="video-caption"]', key: 'caption' },
  { name: 'audio title', block: { id: 'm', type: 'audio', data: { url: `${SAMPLES}/soundhelix-song-1.mp3` } }, sel: '[data-role="audio-title"]', key: 'title' },
  { name: 'audio caption', block: { id: 'm', type: 'audio', data: { url: `${SAMPLES}/soundhelix-song-1.mp3`, captionVisible: true } }, sel: '[data-role="audio-caption"]', key: 'caption' },
  { name: 'file caption', block: { id: 'm', type: 'file', data: { url: `${SAMPLES}/release-notes.txt`, fileName: 'release-notes.txt', captionVisible: true } }, sel: '[data-role="file-caption"]', key: 'caption' },
  { name: 'embed caption', block: { id: 'm', type: 'embed', data: { service: 'googledrive', source: 'https://drive.google.com/file/d/abc/view', embed: 'https://drive.google.com/file/d/abc/preview', width: 600, height: 320, captionVisible: true } }, sel: '[data-role="embed-caption"]', key: 'caption' },
  { name: 'image caption', block: { id: 'm', type: 'image', data: { url: 'http://localhost:4444/test/playwright/fixtures/image/shot.png', caption: 'Old' } }, sel: '[role="textbox"]', key: 'caption' },
];

const dataOf = (saved: unknown, id: string): Record<string, unknown> | undefined =>
  (saved as Block[]).find(b => b.id === id)?.data;

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.route('**/drive.google.com/**', route => route.fulfill({ contentType: 'text/html', body: '<p>x</p>' }));
});

for (const field of FIELDS) {
  test(`Cmd+Z in a ${field.name} before blur takes back the typing, and redo brings it back`, async ({ page }) => {
    await mountExact(page, [field.block, OUT]);
    // An older edit that the undo must leave alone.
    await page.getByText('outside', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await pause(page);
    const before = await snapshotExact(page);
    const input = page.locator(`[data-blok-id="m"] ${field.sel}`);

    await input.focus();
    await page.keyboard.press('End');
    await page.keyboard.type('Typed');
    await page.keyboard.press(UNDO);
    await pause(page, 400);

    const undone = await snapshotExact(page);

    expect(JSON.stringify(dataOf(undone.saved, 'out')?.text), 'the older paragraph edit was undone').toContain('outsideX');
    expect(dataOf(undone.saved, 'm')?.[field.key], 'the typing is still saved').toBe(dataOf(before.saved, 'm')?.[field.key]);
    await expect(page.locator(`[data-blok-id="m"] ${field.sel}`)).not.toContainText('Typed');

    await page.keyboard.press(REDO);
    await pause(page, 400);

    expect(dataOf((await snapshotExact(page)).saved, 'm')?.[field.key], 'redo').toMatch(/Typed$/);
  });
}
