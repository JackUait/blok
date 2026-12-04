import type { Locator, Page } from '@playwright/test';
import type { Blok } from '@/types';
import type { AgentModelRequest } from '@/types/api';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/** The first 8 characters of each doodle drawing (src/components/modules/assistant/character/drawing.ts). */
const LOOPS = 'M5.9 3.3';
const LINE = 'M5.6 3.3';
const TANGLE = 'M6.3 3.7';

interface ScriptedResponse {
  content: Array<Record<string, unknown>>;
  stop_reason: string;
}

interface Seen {
  state: string | null;
  size: number;
  /** His body's line. */
  line: string;
  /** His doodle's line. */
  doodleLine: string;
  doodle: string;
  /** The pen's place on the doodle line, or null when the line is fully drawn. */
  pen: number | null;
  eye: number;
  happy: boolean;
  flat: boolean;
  color: string;
  overflow: string;
}

declare global {
  interface Window {
    blokInstance?: Blok;
    characterScript?: ScriptedResponse[];
    /** Each held model call; calling one lets it answer. */
    characterGates?: Array<() => void>;
  }
}

const setup = async (page: Page, script: ScriptedResponse[]): Promise<void> => {
  await page.evaluate(async ({ holder, responses }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.append(container);
    window.characterScript = responses;
    window.characterGates = [];

    const blok = new window.Blok({
      holder,
      data: { blocks: [
        { id: 'p1', type: 'paragraph', data: { text: 'The quick brown fox' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
      ] },
      agent: {
        assistant: {
          name: 'Claude',
          model: async (request: AgentModelRequest) => {
            await new Promise<void>((resolve) => {
              window.characterGates?.push(resolve);
              request.signal.addEventListener('abort', () => resolve());
            });

            const next = window.characterScript?.shift();

            if (next === undefined) {
              throw new Error('unscripted model call');
            }

            return next;
          },
        },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, responses: script });
};

const release = (page: Page): Promise<void> => page.evaluate(() => window.characterGates?.shift()?.());

const bar = (page: Page): Locator => page.getByRole('dialog', { name: 'Ask AI' });

/** What the one Blok on screen inside `scope` looks like right now. */
const see = (scope: Locator): Promise<Seen | null> => scope.evaluate((root) => {
  const svg = [...root.querySelectorAll<SVGSVGElement>('svg[data-blok-character]')].find((candidate) => candidate.getBoundingClientRect().width > 0);
  const part = (name: string): SVGElement | null => svg?.querySelector<SVGElement>(`[data-blok-character-part="${name}"]`) ?? null;
  const doodle = part('doodle');

  if (svg === undefined || doodle === null) {
    return null;
  }

  return {
    state: svg.getAttribute('data-blok-character'),
    size: svg.getBoundingClientRect().width,
    line: getComputedStyle(svg.querySelector('[data-blok-character-part="body"] rect') ?? doodle).strokeWidth,
    doodleLine: getComputedStyle(doodle).strokeWidth,
    doodle: (doodle.getAttribute('d') ?? '').slice(0, 8),
    pen: doodle.getAttribute('stroke-dasharray') === 'none' ? null : Number(doodle.getAttribute('stroke-dashoffset')),
    eye: Number(part('eye')?.getAttribute('height')),
    happy: part('joy')?.getAttribute('display') === 'inline',
    flat: part('flat')?.getAttribute('display') === 'inline',
    color: getComputedStyle(svg).color,
    overflow: getComputedStyle(svg).overflow,
  };
});

const openBar = async (page: Page): Promise<void> => {
  await page.getByText('Second').click();
  await page.keyboard.press(`${MOD}+j`);
  await expect(bar(page)).toBeVisible();
  // Park the pointer far from him, so nothing here reads as hover.
  await page.mouse.move(5, 5);
};

test.describe('Blok, the Ask AI character', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test.afterEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: null });
  });

  test('rests in the bar at 24px with a 1.25px line, his loops drawn and free to stand above his box', async ({ page }) => {
    await setup(page, []);
    await openBar(page);

    await expect.poll(async () => (await see(bar(page)))?.eye).toBeCloseTo(3.4, 1);

    // The bar scales in, so his size settles a moment after he shows.
    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'rest', size: 24, doodle: LOOPS, pen: null, happy: false, flat: false, overflow: 'visible' });
    expect(Number.parseFloat((await see(bar(page)))?.line ?? '0') * 24 / 20).toBeCloseTo(1.25, 2);
    expect(Number.parseFloat((await see(bar(page)))?.doodleLine ?? '0') * 24 / 20).toBeCloseTo(1.25 * 0.65, 2);
  });

  test('listens once you type: eyes wide, and a line over his head that writes itself and runs off', async ({ page }) => {
    await setup(page, []);
    await openBar(page);
    await page.keyboard.type('Write a plan');

    await expect.poll(async () => (await see(bar(page)))?.doodle).toBe(LINE);
    await expect.poll(async () => (await see(bar(page)))?.eye).toBeCloseTo(3.4 * 1.22, 1);

    const pens: number[] = [];

    // One lap of the line takes 3.3s.
    await expect.poll(async () => {
      pens.push((await see(bar(page)))?.pen ?? 0);

      return pens.some((pen) => pen > 0.2 && pen < 0.9) && pens.some((pen) => pen === 0) && pens.some((pen) => pen < -0.1);
    }, { timeout: 8000, intervals: [100] }).toBe(true);
    expect((await see(bar(page)))?.state).toBe('listen');
  });

  test('thinks with a tangle in colour, then is pleased with his own loops when the answer lands', async ({ page }) => {
    await setup(page, [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'All done.' }] }]);
    await openBar(page);

    const ink = (await see(bar(page)))?.color;

    await page.keyboard.type('Write');
    await page.keyboard.press('Enter');

    await expect.poll(async () => (await see(bar(page)))?.state).toBe('think');
    await expect.poll(async () => (await see(bar(page)))?.doodle).toBe(TANGLE);
    await expect.poll(async () => (await see(bar(page)))?.color).not.toBe(ink);

    await release(page);
    await expect(bar(page).getByText('All done.')).toBeVisible();

    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'done', doodle: LOOPS, happy: true, color: ink });
  });

  test('looks flat when the run is stopped', async ({ page }) => {
    await setup(page, [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Never shown.' }] }]);
    await openBar(page);
    await page.keyboard.type('Write');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await see(bar(page)))?.state).toBe('think');

    await bar(page).getByRole('button', { name: 'Stop' }).click();

    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'stop', flat: true, happy: false, doodle: LOOPS });
  });

  test('stands still for people who asked for less motion, each state drawn in full', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setup(page, []);
    await openBar(page);
    await page.keyboard.type('Write a plan');

    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'listen', doodle: LINE, pen: null });

    const before = await see(bar(page));

    await expect.poll(async () => await see(bar(page)), { timeout: 1500, intervals: [300] }).toEqual(before);
  });

  test('sits in the toolbar\'s Ask AI row at 24px, with the same 1.25px line, and perks up while the row is hovered', async ({ page }) => {
    await setup(page, []);
    await page.getByText('The quick brown fox').click();
    await page.keyboard.press(`${MOD}+a`);

    const row = page.getByRole('menuitem', { name: 'Ask AI', exact: true });

    await expect(row).toBeVisible();
    await page.mouse.move(5, 5);
    await expect.poll(async () => (await see(row))?.eye).toBeCloseTo(3.4, 1);
    // The toolbar scales in, so his size settles a moment after he shows.
    await expect.poll(async () => await see(row)).toMatchObject({ state: 'rest', size: 24, doodle: LOOPS });
    expect(Number.parseFloat((await see(row))?.line ?? '0') * 24 / 20).toBeCloseTo(1.25, 2);

    await row.hover();
    await expect.poll(async () => (await see(row))?.eye).toBeCloseTo(3.4 * 1.16, 1);
  });
});
