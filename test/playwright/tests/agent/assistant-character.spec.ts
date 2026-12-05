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
  /** His doodle's ink: the only part that takes colour while he works. */
  doodleColor: string;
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

const bar = (page: Page): Locator => page.getByRole('dialog', { name: 'Hand it to Blok' });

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
    doodleColor: getComputedStyle(doodle).color,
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
    await page.emulateMedia({ reducedMotion: null, colorScheme: null });
  });

  test('rests in the bar at 28px with a 1.25px line, his loops drawn and free to stand above his box', async ({ page }) => {
    await setup(page, []);
    await openBar(page);

    await expect.poll(async () => (await see(bar(page)))?.eye).toBeCloseTo(3.4, 1);

    // The bar scales in, so his size settles a moment after he shows.
    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'rest', size: 28, doodle: LOOPS, pen: null, happy: false, flat: false, overflow: 'visible' });
    expect(Number.parseFloat((await see(bar(page)))?.line ?? '0') * 28 / 20).toBeCloseTo(1.25, 2);
    expect(Number.parseFloat((await see(bar(page)))?.doodleLine ?? '0') * 28 / 20).toBeCloseTo(1.25 * 0.65, 2);
    await expect(bar(page).locator('[data-blok-character]')).toHaveCount(1);
  });

  test('at rest only his eyes show over the bar\'s top edge; he climbs up and sits on it once you type', async ({ page }) => {
    await setup(page, []);
    await openBar(page);

    /** His parts against the bar's top edge, in px. Positive is under the edge. */
    const seat = (): Promise<{ eyeTop: number; eyeBottom: number; bodyBottom: number; left: number; clip: string }> => bar(page).evaluate((root) => {
      const edge = root.getBoundingClientRect().top;
      const host = root.querySelector('[data-blok-assistant-icon]');
      const eye = root.querySelector('[data-blok-character-part="eye"]')?.getBoundingClientRect();
      const body = root.querySelector('[data-blok-character-part="body"] rect')?.getBoundingClientRect();

      if (host === null || eye === undefined || body === undefined) {
        throw new Error('no Blok in the bar');
      }

      return {
        eyeTop: eye.top - edge,
        eyeBottom: eye.bottom - edge,
        bodyBottom: body.bottom - edge,
        left: host.getBoundingClientRect().left - root.getBoundingClientRect().left,
        clip: getComputedStyle(host).clipPath,
      };
    });

    // Resting: his eyes are over the edge, the rest of his body is under it, where the card hides it.
    await expect.poll(async () => (await seat()).bodyBottom).toBeGreaterThan(7);
    expect((await seat()).eyeTop).toBeLessThan(-1.5);
    expect((await seat()).eyeBottom).toBeLessThan(3);
    // 14px inside the card, past its 1px line.
    expect((await seat()).left).toBeCloseTo(15, 0);
    expect((await seat()).clip).toBe('inset(-40px -40px 0px)');

    await page.keyboard.type('Write a plan');

    // Up: his body's bottom line rests on the edge.
    await expect.poll(async () => Math.abs((await seat()).bodyBottom)).toBeLessThan(1.6);
    expect((await seat()).eyeBottom).toBeLessThan(-5);

    // An empty field again: he sinks back to a peek.
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await seat()).bodyBottom).toBeGreaterThan(7);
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

  test('thinks with a tangle in colour while his body keeps its ink, then is pleased with his own loops when the answer lands', async ({ page }) => {
    await setup(page, [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'All done.' }] }]);
    await openBar(page);

    const ink = (await see(bar(page)))?.color;

    await page.keyboard.type('Write');
    await page.keyboard.press('Enter');

    await expect.poll(async () => (await see(bar(page)))?.state).toBe('think');
    await expect.poll(async () => (await see(bar(page)))?.doodle).toBe(TANGLE);
    await expect.poll(async () => (await see(bar(page)))?.doodleColor).not.toBe(ink);
    expect((await see(bar(page)))?.color).toBe(ink);

    await release(page);
    await expect(bar(page).getByText('All done.')).toBeVisible();

    await expect.poll(async () => await see(bar(page))).toMatchObject({ state: 'done', doodle: LOOPS, happy: true, color: ink, doodleColor: ink });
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

  test('sits in the toolbar\'s row at 24px, with the same 1.25px line, his body on the label\'s line, and perks up while the row is hovered', async ({ page }) => {
    await setup(page, []);
    await page.getByText('The quick brown fox').click();
    await page.keyboard.press(`${MOD}+a`);

    const row = page.getByRole('menuitem', { name: 'Hand it to Blok', exact: true });
    // He stands beside the button, in the line that holds it.
    const seat = row.locator('xpath=..');

    await expect(row).toBeVisible();
    await page.mouse.move(5, 5);
    await expect.poll(async () => (await see(seat))?.eye).toBeCloseTo(3.4, 1);
    // The toolbar scales in, so his size settles a moment after he shows.
    await expect.poll(async () => await see(seat)).toMatchObject({ state: 'rest', size: 24, doodle: LOOPS });
    expect(Number.parseFloat((await see(seat))?.line ?? '0') * 24 / 20).toBeCloseTo(1.25, 2);

    /** How far his body's middle is under the label's middle, in px. */
    const drop = (): Promise<number> => seat.evaluate((line) => {
      const body = line.querySelector('[data-blok-character-part="body"] rect')?.getBoundingClientRect();
      const label = line.querySelector('[data-blok-ask-ai-label]')?.getBoundingClientRect();

      if (body === undefined || label === undefined) {
        throw new Error('no Blok or no label in the row');
      }

      return (body.top + body.height / 2) - (label.top + label.height / 2);
    });

    await expect.poll(async () => Math.abs(await drop())).toBeLessThan(0.8);

    await row.hover();
    await expect.poll(async () => (await see(seat))?.eye).toBeCloseTo(3.4 * 1.16, 1);
  });

  test('stands beside the row\'s plate: a press on him opens nothing, hovering him lights nothing, and his loops stay off the plate', async ({ page }) => {
    await setup(page, []);
    await page.getByText('The quick brown fox').click();
    await page.keyboard.press(`${MOD}+a`);

    const row = page.getByRole('menuitem', { name: 'Hand it to Blok', exact: true });
    const blok = row.locator('xpath=..').locator('[data-blok-ask-ai-blok]');

    await expect(blok).toBeVisible();
    await expect(row.locator('[data-blok-ask-ai-blok]')).toHaveCount(0);

    // The toolbar scales in; measure once it has settled.
    await expect.poll(async () => (await see(row.locator('xpath=..')))?.size).toBe(24);

    const geometry = await row.evaluate((button) => {
      const body = button.parentElement?.querySelector('[data-blok-character-part="body"] rect')?.getBoundingClientRect();
      const label = button.querySelector('[data-blok-ask-ai-label]')?.getBoundingClientRect();
      const plate = button.getBoundingClientRect();

      if (body === undefined || label === undefined) {
        throw new Error('no Blok or no label in the row');
      }

      return { clear: plate.left - body.right, labelIn: label.left - plate.left };
    });

    // 6px between his body and the plate (his 1.25px line rounds it), and 10px of plate before the label.
    expect(geometry.clear).toBeGreaterThan(5.5);
    expect(geometry.clear).toBeLessThan(7.5);
    expect(geometry.labelIn).toBeCloseTo(10, 1);

    await blok.hover();
    await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

    await blok.click();
    await expect(bar(page)).toHaveCount(0);
    await expect(row).toBeVisible();

    await row.hover();
    await expect(row).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  test('reacts to a press on him in the toolbar row: eyes shut while held, pleased once let go', async ({ page }) => {
    await setup(page, []);
    await page.getByText('The quick brown fox').click();
    await page.keyboard.press(`${MOD}+a`);

    const row = page.getByRole('menuitem', { name: 'Hand it to Blok', exact: true });
    const seat = row.locator('xpath=..');
    const blok = seat.locator('[data-blok-ask-ai-blok]');

    await expect.poll(async () => (await see(seat))?.size).toBe(24);

    const box = await blok.boundingBox();

    if (box === null) {
      throw new Error('no Blok in the row');
    }

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(async () => (await see(seat))?.eye).toBeLessThan(1);

    await page.mouse.up();
    await expect.poll(async () => (await see(seat))?.happy).toBe(true);
    await expect(bar(page)).toHaveCount(0);
  });

  test('shows the system grab hand over him, in the bar and in the toolbar row, and grabbing while pressed', async ({ page }) => {
    await setup(page, []);
    await page.getByText('The quick brown fox').click();
    await page.keyboard.press(`${MOD}+a`);

    const inRow = page.getByRole('menuitem', { name: 'Hand it to Blok', exact: true }).locator('xpath=..').locator('[data-blok-ask-ai-blok]');

    await expect(inRow).toBeVisible();
    await expect(inRow).toHaveCSS('cursor', 'grab');
    await inRow.hover();
    await page.mouse.down();
    await expect(inRow).toHaveCSS('cursor', 'grabbing');
    await page.mouse.up();
    // The label next to him keeps the row's own pointer.
    await expect(page.getByRole('menuitem', { name: 'Hand it to Blok', exact: true }).locator('[data-blok-ask-ai-label]')).not.toHaveCSS('cursor', 'grab');

    await page.keyboard.press('Escape');
    await openBar(page);
    await page.keyboard.type('Write a plan');

    const inBar = bar(page).locator('[data-blok-assistant-icon]');
    const box = await inBar.boundingBox();

    if (box === null) {
      throw new Error('no Blok in the bar');
    }

    await expect(inBar).toHaveCSS('cursor', 'grab');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(inBar).toHaveCSS('cursor', 'grabbing');
    await page.mouse.up();
    await expect(inBar).toHaveCSS('cursor', 'grab');
  });

  test('is pleased when you stroke him from side to side, and not by a pointer that only crosses him', async ({ page }) => {
    await setup(page, []);
    await openBar(page);
    await page.keyboard.type('Write a plan');
    await expect.poll(async () => (await see(bar(page)))?.state).toBe('listen');

    const box = await bar(page).locator('[data-blok-assistant-icon]').boundingBox();

    if (box === null) {
      throw new Error('no Blok in the bar');
    }

    const y = box.y + box.height / 2;

    // Crossing him once.
    await page.mouse.move(box.x - 20, y);
    await page.mouse.move(box.x + box.width + 20, y, { steps: 6 });

    const after: boolean[] = [];

    // A few frames later he is still not pleased.
    await expect.poll(async () => {
      after.push((await see(bar(page)))?.happy ?? false);

      return after.length;
    }, { intervals: [80] }).toBeGreaterThanOrEqual(5);
    expect(after).not.toContain(true);

    // Stroking him.
    await page.mouse.move(box.x + 6, y);
    for (const turn of [0, 1, 2, 3, 4, 5]) {
      await page.mouse.move(box.x + (turn % 2 === 0 ? box.width - 6 : 6), y, { steps: 5 });
    }
    await expect.poll(async () => (await see(bar(page)))?.happy).toBe(true);
  });

  test('in the dark theme his body is solid and his eyes are holes that show what is behind him', async ({ page }) => {
    await setup(page, []);
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-blok-theme', 'dark');
      document.body.style.background = 'rgb(25, 25, 24)';
    });
    await openBar(page);
    await page.keyboard.type('Write a plan');
    await page.mouse.move(5, 5);
    // Looking at the text, so his eyes are open and still; and up on the edge, so he has stopped climbing.
    await expect.poll(async () => (await see(bar(page)))?.eye).toBeGreaterThan(3.4);
    await expect.poll(() => bar(page).evaluate((root) => {
      const body = root.querySelector('[data-blok-character-part="body"] rect')?.getBoundingClientRect();

      return body === undefined ? 99 : Math.abs(body.bottom - root.getBoundingClientRect().top);
    })).toBeLessThan(1.6);

    const spots = await bar(page).evaluate((root) => {
      const rect = root.querySelector('[data-blok-character-part="body"] rect');
      const eye = root.querySelector('[data-blok-character-cut="eye"]');
      const ink = root.querySelector('[data-blok-character-ink]');

      if (rect === null || eye === null || ink === null) {
        throw new Error('no Blok in the bar');
      }

      const body = rect.getBoundingClientRect();
      const hole = eye.getBoundingClientRect();

      return {
        fill: getComputedStyle(rect).fill,
        inkColor: getComputedStyle(rect).color,
        shown: getComputedStyle(ink).visibility,
        eye: [hole.left + hole.width / 2, hole.top + hole.height / 2],
        // Low in his body, under his eyes and well inside his outline.
        chin: [body.left + body.width / 2, body.bottom - 3],
        beside: [body.left - 8, body.top + body.height / 2],
      };
    });

    expect(spots.fill).toBe(spots.inkColor);
    expect(spots.shown).toBe('hidden');

    const shot = (await page.screenshot()).toString('base64');
    const seen = await page.evaluate(async ({ image, points }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');

      if (context === null) {
        throw new Error('no canvas');
      }
      context.drawImage(bitmap, 0, 0);

      const scale = bitmap.width / window.innerWidth;

      return points.map(([x, y]) => Array.from(context.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data.slice(0, 3)));
    }, { image: shot, points: [spots.eye, spots.chin, spots.beside] });
    const [eye, chin, beside] = seen;
    const far = (a: number[], b: number[]): number => Math.max(...a.map((value, index) => Math.abs(value - b[index])));

    // His body is light ink on the dark page; his eye shows the page, not the ink.
    expect(far(chin, beside)).toBeGreaterThan(120);
    expect(far(eye, beside)).toBeLessThan(40);

    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-blok-theme');
      document.body.style.removeProperty('background');
    });
  });

  test('in the light theme his body stays an outline and the face he shows is drawn in ink', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await setup(page, []);
    await openBar(page);

    const look = await bar(page).evaluate((root) => ({
      fill: getComputedStyle(root.querySelector('[data-blok-character-part="body"] rect') ?? root).fill,
      shown: getComputedStyle(root.querySelector('[data-blok-character-ink]') ?? root).visibility,
    }));

    expect(look).toEqual({ fill: 'none', shown: 'visible' });
  });
});

const EDIT: ScriptedResponse[] = [
  {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'use-1', name: 'blok_execute', input: { commands: [{ name: 'block.insert', args: { type: 'paragraph', data: { text: 'A written paragraph.' }, position: 'end' } }] } }],
  },
  { stop_reason: 'end_turn', content: [{ type: 'text', text: 'There you go.' }] },
];

/** Lets the model call that is waiting now answer. */
const answer = async (page: Page): Promise<void> => {
  await expect.poll(() => page.evaluate(() => window.characterGates?.length ?? 0)).toBeGreaterThan(0);
  await release(page);
};

test.describe('The bar around Blok', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  const box = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
    const found = await target.boundingBox();

    if (found === null) {
      throw new Error('not on screen');
    }

    return found;
  };

  test('greets with "What\'s the plan?", starts its field and chips on the card\'s 12px edge, and shows no box on the focused field', async ({ page }) => {
    await setup(page, []);
    await openBar(page);

    const field = bar(page).getByRole('textbox');

    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('placeholder', 'What’s the plan?');
    // The shared field ring is still drawn, in a see-through colour.
    await expect(field).toHaveCSS('box-shadow', /^rgba\(0, 0, 0, 0\)/);
    await expect(field).toHaveCSS('outline-style', 'none');
    // 12px inside the card, past its 1px line. The bar scales in, so its size settles a moment after it shows.
    await expect.poll(async () => (await box(field)).x - (await box(bar(page))).x).toBeCloseTo(13, 1);
  });

  test('Stop is a disc with a square in it, and nothing spins round it', async ({ page }) => {
    await setup(page, [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Never shown.' }] }]);
    await openBar(page);
    await page.keyboard.type('Write');
    await page.keyboard.press('Enter');

    const stop = bar(page).getByRole('button', { name: 'Stop' });

    await expect(stop).toBeVisible();

    const look = await stop.evaluate((button) => {
      const glyph = button.querySelector('[data-blok-assistant-stop-glyph]');

      if (glyph === null) {
        throw new Error('no glyph');
      }

      return {
        arc: getComputedStyle(button, '::before').content,
        side: glyph.getBoundingClientRect().width,
        corner: Number(glyph.querySelector('rect')?.getAttribute('rx')),
      };
    });

    expect(look.arc).toBe('none');
    expect(look.side).toBeCloseTo(10, 0);
    // A fifth of its side: a square, not a dot.
    expect(look.corner).toBe(2);
    await stop.click();
  });

  test('after an edit, Keep and Discard are icon buttons the size of Send, in line with it, named for screen readers', async ({ page }) => {
    await setup(page, EDIT);
    await openBar(page);
    await page.keyboard.type('Write a paragraph');
    await page.keyboard.press('Enter');
    await answer(page);
    await answer(page);

    const keep = bar(page).getByRole('button', { name: 'Keep' });
    const discard = bar(page).getByRole('button', { name: 'Discard' });
    const send = bar(page).getByRole('button', { name: 'Send' });

    await expect(keep).toBeVisible();
    await expect(bar(page).getByRole('textbox')).toHaveAttribute('placeholder', 'So, what next?');
    await expect(keep).toHaveText('');
    await expect(discard).toHaveText('');

    const [k, d, s] = await Promise.all([box(keep), box(discard), box(send)]);

    expect([k.width, k.height, d.width, d.height]).toEqual([s.width, s.height, s.width, s.height]);
    expect(s.width).toBe(26);
    expect(k.x).toBeCloseTo(s.x, 0);
    await expect(discard).toHaveCSS('border-top-left-radius', '50%');
    // Keep has Blok's shape: a rounded square, not a disc.
    expect(Number.parseFloat(await keep.evaluate((button) => getComputedStyle(button).borderTopLeftRadius))).toBe(8);
  });

  test('on hover Keep\'s check shuts and Blok\'s happy eyes open, without the check being drawn again', async ({ page }) => {
    await setup(page, EDIT);
    await openBar(page);
    await page.keyboard.type('Write a paragraph');
    await page.keyboard.press('Enter');
    await answer(page);
    await answer(page);

    const keep = bar(page).getByRole('button', { name: 'Keep' });
    const check = keep.locator('[data-blok-assistant-keep-check]');
    const eyes = keep.locator('[data-blok-assistant-keep-eyes]');

    await expect(keep).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(eyes).toHaveCSS('transform', 'matrix(1, 0, 0, 0, 0, 0)');
    await expect(check).toHaveCSS('transform', 'none');

    await keep.hover();
    await expect(eyes).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await expect(check).toHaveCSS('transform', 'matrix(1, 0, 0, 0, 0, 0)');
    expect(await check.evaluate((drawing) => getComputedStyle(drawing.querySelector('path') ?? drawing).animationName)).toBe('none');
    // Keep itself does not grow.
    await expect(keep).toHaveCSS('transform', 'none');
  });
});
