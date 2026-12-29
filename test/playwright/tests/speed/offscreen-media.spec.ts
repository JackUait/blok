/**
 * Speed law: pictures and media far below the screen start nothing while the
 * page opens, and start when the reader gets there.
 *
 * It counts requests, not milliseconds. The media sits far past the distance at
 * which Blok (1,000 px) and the browsers (up to a few thousand px) start early.
 * See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const MEDIA_HOST = 'media.example.test';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** Each kind is there 30 times: 300 blocks, some with two pictures. */
const EACH = 30;
/** Plain lines above the media, about 20,000 px. */
const LINES = 700;

const url = (name: string): string => `https://${MEDIA_HOST}/${name}`;

const mediaBlocks = (at: number): OutputBlockData[] => [
  { id: `image${at}`, type: 'image', data: { url: url(`image-${at}.png`), naturalWidth: 100, naturalHeight: 60 } },
  { id: `inline${at}`, type: 'paragraph', data: { text: `Text <img src="${url(`inline-${at}.png`)}" alt=""> more` } },
  { id: `mention${at}`, type: 'paragraph', data: { text: `See <a data-blok-page-id="m${at}">Page</a>` } },
  { id: `page${at}`, type: 'page', data: { pageId: `p${at}` } },
  { id: `todo${at}`, type: 'list', data: { text: 'Ship it', style: 'checklist', checked: false, assignees: [{ id: `u${at}` }] } },
  {
    id: `bookmark${at}`,
    type: 'bookmark',
    data: { url: 'https://example.com/', title: 'Site', image: url(`cover-${at}.png`), favicon: url(`favicon-${at}.png`) },
  },
  { id: `audio${at}`, type: 'audio', data: { url: url(`sound-${at}.mp3`), title: 'Song', coverUrl: url(`art-${at}.png`) } },
  { id: `video${at}`, type: 'video', data: { url: url(`film-${at}.mp4`), loop: true, autoplay: true, hideControls: true } },
  { id: `file${at}`, type: 'file', data: { url: url(`file-${at}.png`), fileName: `file-${at}.png`, size: 100 } },
  { id: `post${at}`, type: 'embed', data: { service: 'twitter', source: `https://x.com/jack/status/${20 + at}`, embed: `https://twitter.com/i/status/${20 + at}` } },
];

/** Asked for after everything else, so a request that started before it is already recorded. */
const FENCE = url('fence');

const lines = (): OutputBlockData[] => Array.from({ length: LINES }, (_, at) => ({ id: `line${at}`, type: 'paragraph', data: { text: `Line ${at}` } }));

const documentBlocks = (): OutputBlockData[] => [
  { id: 'first', type: 'image', data: { url: url('on-screen.png'), naturalWidth: 100, naturalHeight: 60 } },
  ...lines(),
  ...Array.from({ length: EACH }, (_, at) => mediaBlocks(at)).flat(),
];

/** Every address outside the test page, in the order it was asked for. */
const recordRequests = async (page: Page): Promise<string[]> => {
  const asked: string[] = [];

  await page.route((address) => address.hostname !== 'localhost' && address.hostname !== '127.0.0.1' && address.protocol.startsWith('http'), async (route) => {
    if (route.request().url() !== FENCE) asked.push(route.request().url());
    await (route.request().resourceType() === 'image'
      ? route.fulfill({ contentType: 'image/png', body: PIXEL })
      : route.abort());
  });

  return asked;
};

const open = async (page: Page, documentData: OutputBlockData[], box = ''): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ blocks, host, style }) => {
    // A variable keeps TypeScript from resolving the built file.
    const toolsUrl = '/dist/tools.mjs';
    const tools = await import(toolsUrl) as Record<string, unknown>;
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-testid', 'editor-box');
    holder.setAttribute('style', style);
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      readOnly: true,
      tools: {
        paragraph: tools.Paragraph,
        list: tools.List,
        toggle: tools.Toggle,
        image: tools.Image,
        bookmark: tools.Bookmark,
        audio: tools.Audio,
        video: tools.Video,
        file: tools.File,
        embed: tools.Embed,
        page: {
          class: tools.Page,
          config: { resolve: (id: string) => ({ title: id, icon: { type: 'image', url: `https://${host}/icon-${id}.png` } }) },
        },
      } as never,
      people: {
        list: () => Array.from({ length: 30 }, (_, at) => ({ id: `u${at}`, name: `Person ${at}`, avatarUrl: `https://${host}/person-${at}.png` })),
        me: () => 'u0',
      },
      data: { blocks },
    });
    await window.blokInstance.isReady;
  }, { blocks: documentData, host: MEDIA_HOST, style: box });
};

/** The picture is in the page, whether or not it has started to load. */
const expectDrawn = async (page: Page, name: string): Promise<void> => {
  await expect.poll(() => page.evaluate((src) => Array.from(document.images).some((image) => image.src === src), url(name)), name).toBe(true);
};

/** Gives observers and lazy pictures several frames to start what they want to start. */
const letMediaStart = async (page: Page): Promise<void> => {
  await page.evaluate(async (fence) => {
    for (const _ of Array.from({ length: 10 })) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    await new Promise((resolve) => requestIdleCallback(resolve));
    await fetch(fence).catch(() => undefined);
  }, FENCE);
};

test.describe('media below the screen', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('starts nothing while the page opens, and starts when the reader gets there', async ({ page }) => {
    const asked = await recordRequests(page);

    await open(page, documentBlocks());
    await expect.poll(() => asked).toContain(url('on-screen.png'));
    // The icons and faces are drawn once the host answered, off the screen.
    await expectDrawn(page, 'icon-m29.png');
    await expectDrawn(page, 'icon-p29.png');
    await expectDrawn(page, 'person-29.png');
    await letMediaStart(page);

    expect(asked).toEqual([url('on-screen.png')]);

    await page.locator('[data-blok-id="post0"]').scrollIntoViewIfNeeded();

    for (const name of ['image-0.png', 'inline-0.png', 'icon-m0.png', 'icon-p0.png', 'person-0.png', 'cover-0.png', 'favicon-0.png', 'art-0.png', 'file-0.png']) {
      await expect.poll(() => asked, name).toContain(url(name));
    }
    await expect.poll(() => asked.some((address) => address.includes('platform.twitter.com'))).toBe(true);
    await expect.poll(() => asked.some((address) => address.startsWith(url('film-')))).toBe(true);
  });

  test('a picture in a closed toggle loads when the toggle opens', async ({ page }) => {
    const asked = await recordRequests(page);

    await open(page, [
      { id: 'toggle', type: 'toggle', data: { text: 'Closed', isOpen: false }, content: ['inside'] },
      { id: 'inside', type: 'page', data: { pageId: 'closed' }, parent: 'toggle' },
    ]);
    await expectDrawn(page, 'icon-closed.png');
    await letMediaStart(page);
    expect(asked).toEqual([]);

    await page.getByRole('button', { name: /expand/i }).click();
    await expect.poll(() => asked).toEqual([url('icon-closed.png')]);
  });

  test('media in a hidden tab with its own scrolling loads when it shows', async ({ page }) => {
    const asked = await recordRequests(page);
    const starts = (name: string): boolean => asked.some((address) => address === url(name));

    await open(page, [
      { id: 'top', type: 'video', data: { url: url('top.mp4') } },
      { id: 'top-page', type: 'page', data: { pageId: 'top' } },
      ...lines(),
      { id: 'low', type: 'video', data: { url: url('low.mp4') } },
      { id: 'low-page', type: 'page', data: { pageId: 'low' } },
    ], 'display:none;height:600px;overflow:auto');
    await expectDrawn(page, 'icon-low.png');
    await letMediaStart(page);
    expect(asked).toEqual([]);

    await page.getByTestId('editor-box').evaluate((box) => {
      box.style.setProperty('display', 'block');
    });
    await expect.poll(() => starts('top.mp4') && starts('icon-top.png')).toBe(true);
    await letMediaStart(page);
    expect(starts('low.mp4') || starts('icon-low.png')).toBe(false);

    await page.locator('[data-blok-id="low"]').scrollIntoViewIfNeeded();
    await expect.poll(() => starts('low.mp4') && starts('icon-low.png')).toBe(true);
  });
});
