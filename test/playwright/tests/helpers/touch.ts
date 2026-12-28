import type { CDPSession, Locator, Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import type { DatabaseConfig } from '@/types/tools/database';
import { TEST_PAGE_URL } from './ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

/** A phone held upright: no hover, a coarse pointer. */
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

export interface Point { x: number; y: number }

/**
 * @param side - free space beside the editor, on both sides
 * @param database - the config of the database tool
 * @param pages - the page tool makes pages, so a card can be dropped on the page
 */
export const openBlok = async (page: Page, blocks: OutputData['blocks'], side = 16, database: DatabaseConfig = {}, pages = false, formulas = false): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ data, padding, databaseConfig, makesPages, withFormulas }) => {
    const viewport = document.createElement('meta');

    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    document.head.append(viewport);
    document.body.style.margin = '0';

    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.padding = `40px ${padding}px`;
    document.body.append(holder);
    // Not a literal: the file is only there after a build.
    const toolsUrl = '/dist/tools.mjs';

    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      tools: { ...(withFormulas ? { equation: { class: (await import(toolsUrl) as { Equation: unknown }).Equation } } : {}), database: { class: window.defaultBlockTools.database.class, config: databaseConfig }, page: { class: window.defaultBlockTools.page.class, config: {
        ...(makesPages ? { databasePages: true, create: () => ({ pageId: 'made' }) } : {}),
        href: (id: string) => `https://workspace.test/pages/${id}`,
        resolve: (id: string) => ({ title: id }),
        search: (query: string) => Promise.resolve(['Harbour', 'Meadow']
          .filter((title) => title.toLowerCase().includes(query.toLowerCase()))
          .map((title) => ({ pageId: title, title }))),
      } } },
    });
    await window.blokInstance.isReady;
  }, { data: blocks, padding: side, databaseConfig: database, makesPages: pages, withFormulas: formulas });
};

export const paragraphs = (count: number): OutputData['blocks'] =>
  Array.from({ length: count }, (_, at) => ({ id: `line-${at}`, type: 'paragraph', data: { text: `Line ${at}` } }));

/** Letters as an Android keyboard sends them: key code 229 with no letter, then the text. */
export const typeOnScreen = async (page: Page, text: string): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);

  for (const letter of text) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 229, key: 'Unidentified' });
    await page.keyboard.insertText(letter);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: 229, key: 'Unidentified' });
  }
  await cdp.detach();
};

/** Lays a keyboard over the page, as iOS does: only the visual viewport gets lower. */
export const showKeyboard = async (page: Page, height: number): Promise<void> => {
  await page.evaluate((covered) => {
    const view = window.visualViewport;

    if (view === null) {
      throw new Error('no visual viewport');
    }
    Object.defineProperty(view, 'height', { configurable: true, get: () => window.innerHeight - covered });
    view.dispatchEvent(new Event('resize'));
  }, height);
};

/** One finger on the screen. */
export class Finger {
  private constructor(private readonly page: Page, private readonly cdp: CDPSession, private at: Point) {}

  public static async down(page: Page, at: Point): Promise<Finger> {
    const finger = new Finger(page, await page.context().newCDPSession(page), at);

    await finger.send('touchStart', [at]);

    return finger;
  }

  /** Longer than the 500ms press that starts a drag. */
  public async hold(): Promise<void> {
    await this.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  }

  public async move(to: Point, steps = 12): Promise<void> {
    const from = this.at;

    for (let step = 1; step <= steps; step++) {
      this.at = { x: from.x + (to.x - from.x) * step / steps, y: from.y + (to.y - from.y) * step / steps };
      await this.send('touchMove', [this.at]);
      await this.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
  }

  /** A second finger lands beside this one. */
  public async addSecond(): Promise<void> {
    await this.send('touchStart', [this.at, { x: this.at.x + 60, y: this.at.y + 60 }]);
  }

  public async up(): Promise<void> {
    await this.send('touchEnd', []);
  }

  public async cancel(): Promise<void> {
    await this.send('touchCancel', []);
  }

  private async send(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]): Promise<void> {
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
  }
}

export const middleOf = (box: { x: number; y: number; width: number; height: number } | null): Point => {
  if (box === null) {
    throw new Error('not on the page');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** A phone shows no ⋮⋮: a finger held still on a block opens its menu. */
export const holdForMenu = async (page: Page, target: Locator): Promise<void> => {
  const finger = await Finger.down(page, middleOf(await target.boundingBox()));

  await finger.hold();
  await finger.up();
};

/**
 * The insert sheet, which the + opens in a narrow window with a mouse. A finger
 * on a phone has no + (it types "/" for the card), so the + is shown for the tap.
 */
export const openInsertSheet = async (page: Page): Promise<void> => {
  await page.addStyleTag({ content: '[data-blok-toolbar] { display: block !important; }' });
  await page.getByTestId('plus-button').tap();
};

const option = (id: string, label: string, color: string, position: string): Record<string, string> => ({ id, label, color, position });

/** A database of plants, open on one view. */
export const garden = (type: 'board' | 'table' | 'list' | 'gallery', locked = false): OutputData['blocks'] => {
  const rows: Array<[string, string]> = [
    ['Sunflower', 'o-seed'], ['Plum tomato', 'o-bed'], ['Runner bean', 'o-bed'], ['Sweet basil', 'o-pick'],
  ];

  return [
    {
      id: 'garden',
      type: 'database',
      content: rows.map((_, at) => `row-${at}`),
      data: {
        title: 'Garden',
        activeViewId: 'v1',
        schema: [
          { id: 'p-title', name: 'Plant', type: 'title', position: 'a0', ...(locked ? { databaseLocked: true } : {}) },
          { id: 'p-stage', name: 'Stage', type: 'select', position: 'a1', config: { options: [
            option('o-seed', 'Seed tray', 'yellow', 'a0'), option('o-bed', 'In the bed', 'green', 'a1'), option('o-pick', 'Ready', 'red', 'a2'),
          ] } },
        ],
        views: [{ id: 'v1', name: 'View', type, position: 'a0', sorts: [], filters: [], visibleProperties: ['p-title', 'p-stage'], ...(type === 'board' ? { groupBy: 'p-stage' } : {}) }],
      },
    },
    ...rows.map(([title, stage], at) => ({
      id: `row-${at}`,
      type: 'database-row',
      parent: 'garden',
      data: { title, position: `a${at}`, properties: { 'p-title': title, 'p-stage': stage } },
    })),
  ];
};

/**
 * @param name - the name of a tool in the bar over the keyboard, which shows while the caret is in the text
 */
export const barTool = (page: Page, name: 'Insert block' | 'More options'): Locator =>
  page.locator('[data-blok-mobile-bar]').getByRole('button', { name, exact: true });
