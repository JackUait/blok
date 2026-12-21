/**
 * Tier 3 (D6) database levers, end to end: the form view, the map view's
 * empty state and host map, the permissions gate and the comments lever.
 * Notion behaviour: https://www.notion.com/help/forms (questions map to
 * properties, answers land as pages) and https://www.notion.com/help/guides/using-maps-in-notion
 * (a map needs a Place property). Blok builds no service: each lever is the host's.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
    tier3Log?: unknown[];
  }
}

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-email', name: 'Email', type: 'email', position: 'a1' },
  { id: 'p-where', name: 'Where', type: 'place', position: 'a2' },
];

const ROWS = [
  { id: 'r1', properties: { 'p-title': 'HQ', 'p-email': 'hq@example.com', 'p-where': { name: 'Head office', lat: 51.5, lon: -0.12 } } },
];

const blocks = (view: Record<string, unknown>): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: SCHEMA,
      views: [{ id: 'v1', name: 'View', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...view }],
      activeViewId: 'v1',
    },
    content: ROWS.map((row) => row.id),
  },
  ...ROWS.map((row, i) => ({
    id: row.id,
    type: 'database-row',
    // A valid fractional key: a new row's position is worked out after it.
    data: { position: `a${i}`, properties: row.properties },
  })),
];

type Lever = 'none' | 'forms' | 'map' | 'readOnlyGate' | 'comments';

/** Levers are functions, so they are built inside the page. */
const mount = async (page: Page, data: OutputBlockData[], lever: Lever, extra: { user?: string; readOnly?: boolean; people?: boolean } = {}): Promise<void> => {
  await page.evaluate(async ({ input, which, user, readOnly, people }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    const log: unknown[] = [];

    window.tier3Log = log;
    const config: Record<string, unknown> = {};

    if (which === 'forms') {
      config.forms = {
        onSubmit: (submission: unknown) => log.push(submission),
        workspaceName: 'Personal',
        link: () => 'https://forms.example.test/f/1',
        emailCopy: (submission: unknown) => log.push({ emailCopy: submission }),
      };
    }
    if (which === 'map') {
      // A stub host map: pins as buttons, a "Click map" button standing in for a click on the canvas.
      config.map = {
        render: (container: HTMLElement, items: Array<{ rowId: string; title: string; color?: string }>, ctx: {
          open(rowId: string): void;
          height: number;
          addingPin(): boolean;
          onAddPin(lngLat: { lng: number; lat: number }): void;
        }) => {
          log.push({ height: ctx.height });
          items.forEach((item) => {
            const pin = document.createElement('button');

            pin.type = 'button';
            pin.textContent = `Pin ${item.title}`;
            pin.dataset.color = item.color ?? '';
            pin.addEventListener('click', () => ctx.open(item.rowId));
            container.appendChild(pin);
          });
          const point = document.createElement('button');

          point.type = 'button';
          point.textContent = 'Click map';
          point.addEventListener('click', () => ctx.onAddPin({ lng: 2.29, lat: 48.85 }));
          container.appendChild(point);
        },
        reverseGeocode: () => Promise.resolve({ name: '5 Avenue Anatole France', address: '5 Avenue Anatole France, 75007 Paris, France' }),
        renderPlace: (container: HTMLElement) => {
          container.append('Mini map');
        },
      };
    }
    if (people === true) {
      config.people = { list: () => Promise.resolve([{ id: 'u-ada', name: 'Ada Lovelace' }]), me: () => 'u-ada' };
    }
    if (which === 'readOnlyGate') {
      config.permissions = { can: (action: string) => action === 'comment' };
    }
    if (which === 'comments') {
      config.comments = { open: (target: unknown) => log.push(target) };
    }
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: input },
      ...(user === undefined ? {} : { user: { id: user } }),
      ...(readOnly === true ? { readOnly: true } : {}),
      tools: {
        database: { class: window.BlokDatabase, config },
        'database-row': { class: window.BlokDatabaseRow },
      },
    });
    await window.blokInstance.isReady;
  }, { input: data, which: lever, user: extra.user, readOnly: extra.readOnly, people: extra.people });
  await expect(page.locator('[data-blok-database-wrapper]')).toBeVisible();
};

const savedRows = async (page: Page): Promise<Array<{ id: string; properties: Record<string, unknown> }>> => page.evaluate(async () => {
  const output = await window.blokInstance?.save();

  return (output?.blocks ?? [])
    .filter((block) => block.type === 'database-row')
    .map((block) => ({ id: block.id ?? '', properties: (block.data as { properties: Record<string, unknown> }).properties }));
});

const question = (page: Page, propertyId: string): Locator => page.locator(`[data-blok-database-form-question="${propertyId}"]`);
const previewQuestion = (preview: Locator, propertyId: string): Locator => preview.locator(`[data-blok-database-form-question="${propertyId}"]`);
const openPreview = async (page: Page): Promise<Locator> => {
  await page.getByRole('button', { name: 'Preview' }).click();

  return page.getByRole('dialog', { name: 'Preview' });
};
const cell = (page: Page, rowId: string, propertyId: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"] [role="gridcell"][data-property-id="${propertyId}"]`);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('form view', () => {
  // notion-motion.md Round 31 §1: the builder has no Submit; the Preview answers.
  test('a submit in the Preview adds the answers as a page and hands them to the host', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');

    await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0);
    const preview = await openPreview(page);

    await previewQuestion(preview, 'p-title').getByRole('textbox').fill('Ada');
    await previewQuestion(preview, 'p-email').getByRole('textbox').fill('ada@example.com');
    await previewQuestion(preview, 'p-where').getByRole('textbox').fill('1 Main St');
    await preview.getByRole('button', { name: 'Submit' }).click();

    await expect(preview.locator('[data-blok-database-form-confirmation]')).toBeVisible();
    const rows = await savedRows(page);
    const added = rows.find((row) => row.properties['p-title'] === 'Ada');

    expect(added?.properties).toMatchObject({ 'p-email': 'ada@example.com', 'p-where': { address: '1 Main St' } });
    expect(await page.evaluate(() => window.tier3Log)).toEqual([
      {
        databaseId: 'db-1', viewId: 'v1', values: { 'p-title': 'Ada', 'p-email': 'ada@example.com', 'p-where': { address: '1 Main St' } }, rowId: added?.id,
        sharing: { public: false, anonymous: false, submissionAccess: 'none' },
      },
    ]);
  });

  test('a required question left empty blocks the submit', async ({ page }) => {
    await mount(page, blocks({ type: 'form', properties: [{ id: 'p-email', visible: true, required: true }] }), 'forms');

    const preview = await openPreview(page);

    await previewQuestion(preview, 'p-title').getByRole('textbox').fill('Ada');
    await preview.getByRole('button', { name: 'Submit' }).click();

    await expect(previewQuestion(preview, 'p-email')).toHaveAttribute('data-invalid', '');
    await expect(previewQuestion(preview, 'p-email').getByRole('textbox')).toBeFocused();
    expect(await savedRows(page)).toHaveLength(1);
    expect(await page.evaluate(() => window.tier3Log)).toEqual([]);
  });
});

// notion-motion.md Round 31 §1: the builder's geometry and its focus flows, in a real browser.
test.describe('form builder, Round 31', () => {
  test('cards are 600 wide and 24 apart, the name is 24/700/30 and the title 40/700/48', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');
    const first = await question(page, 'p-title').boundingBox();
    const second = await question(page, 'p-email').boundingBox();

    expect(first?.width).toBe(600);
    expect(Math.round((second?.y ?? 0) - ((first?.y ?? 0) + (first?.height ?? 0)))).toBe(24);
    const name = question(page, 'p-email').getByTestId('database-form-question-name');

    await expect(name).toHaveCSS('font-size', '24px');
    await expect(name).toHaveCSS('font-weight', '700');
    await expect(name).toHaveCSS('line-height', '30px');
    const title = page.getByRole('textbox', { name: 'Form title' });

    await expect(title).toHaveAttribute('placeholder', 'Form title');
    await expect(title).toHaveCSS('font-size', '40px');
    await expect(title).toHaveCSS('line-height', '48px');
    await expect(page.getByRole('textbox', { name: 'Description (optional)' })).toHaveCSS('font-size', '16px');
  });

  test('hover grows the ring to 1.25px over 0.3s; the gap "+" sits 8 left of the card, centred on the gap', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');
    const card = question(page, 'p-email');

    await card.hover();
    // toHaveCSS retries until the 0.3s transition has ended.
    await expect(card).toHaveCSS('box-shadow', /1\.25px, .* 0px 0px 0px 1\.25px inset/);
    const gap = card.locator('[data-blok-database-form-gap]');

    await gap.hover({ position: { x: 60, y: 12 } });
    const add = card.getByTestId('database-form-insert-question');

    await expect(add).toHaveCSS('opacity', '1');
    const box = await card.boundingBox();
    const prev = await question(page, 'p-title').boundingBox();
    const plus = await add.evaluate((el) => {
      const r = el.getBoundingClientRect();

      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    });

    // A 32 box turned 45° spans 32√2; its centre is 16 + 8 left of the card.
    expect(Math.round((box?.x ?? 0) - plus.cx)).toBe(24);
    expect(Math.round(plus.cy - ((prev?.y ?? 0) + (prev?.height ?? 0) + 12))).toBe(0);
    await add.click();
    await expect(page.locator('[data-blok-database-form-slot]')).toHaveCSS('height', '36px');
    const row = page.getByTestId('database-form-new-text');

    // The panel scales in as it opens: read the sizes once it has settled.
    await expect.poll(async () => (await row.boundingBox())?.height).toBe(44);
    expect((await row.locator('[data-blok-database-panel-icon]').boundingBox())?.width).toBe(32);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-database-form-slot]')).toHaveCount(0);
  });

  test('Tab from the title into the description keeps focus there, and both are saved', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');
    const title = page.getByRole('textbox', { name: 'Form title' });

    await title.click();
    await page.keyboard.type('Signup');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: 'Description (optional)' })).toBeFocused();
    await page.keyboard.type('Tell us');
    await page.keyboard.press('Enter');
    const form = await page.evaluate(async () => {
      const saved = await window.blokInstance?.save();

      return (saved?.blocks.find((block) => block.id === 'db-1')?.data as { views: Array<{ form?: unknown }> }).views[0].form;
    });

    expect(form).toMatchObject({ title: 'Signup', description: 'Tell us' });
  });

  test('a rename in the card, then a click on its ⋯, opens Question options at once', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');
    const name = question(page, 'p-email').getByTestId('database-form-question-name');

    await name.fill('Work email');
    await question(page, 'p-email').getByTestId('database-form-question-menu').click();
    await expect(page.getByTestId('database-form-question-settings')).toBeVisible();
    await expect(page.getByTestId('database-form-question-settings')).toContainText('Question options');
  });
});

// research/23 §6: anonymous responses and the thank-you screen.
test.describe('form view, research/23 §6', () => {
  const anonymous = (): OutputBlockData[] => blocks({ type: 'form', form: { anonymous: true } });

  test('a respondent of an anonymous form sees "Submitting response anonymously" above the questions', async ({ page }) => {
    await mount(page, anonymous(), 'forms', { readOnly: true });

    const pill = page.getByText('Submitting response anonymously');

    await expect(pill).toBeVisible();
    const pillBox = await pill.boundingBox();
    const questionBox = await question(page, 'p-title').boundingBox();

    expect(pillBox !== null && questionBox !== null && pillBox.y < questionBox.y).toBe(true);
  });

  test('an anonymous answer is a row with no author, and the thank-you screen opens it and emails a copy', async ({ page }) => {
    await mount(page, anonymous(), 'forms', { user: 'u-ada' });
    const preview = await openPreview(page);

    await previewQuestion(preview, 'p-title').getByRole('textbox').fill('FormResp1');
    await preview.getByRole('button', { name: 'Submit' }).click();
    await preview.getByRole('button', { name: 'Email me a copy' }).click();

    const log = await page.evaluate(() => window.tier3Log);

    expect(log).toEqual([
      expect.objectContaining({ values: { 'p-title': 'FormResp1' } }),
      { emailCopy: expect.objectContaining({ values: { 'p-title': 'FormResp1' }, sharing: { public: false, anonymous: true, submissionAccess: 'none' } }) },
    ]);
    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.filter((block) => block.type === 'database-row'));
    const added = saved?.find((block) => (block.data as { properties: Record<string, unknown> }).properties['p-title'] === 'FormResp1');

    expect(added?.createdBy).toBeUndefined();
    expect(added?.data).toMatchObject({ anonymous: true });

    await preview.getByRole('button', { name: 'View my response' }).click();
    await expect(page.locator('[data-blok-database-drawer] [data-blok-database-drawer-title]')).toHaveValue('FormResp1');
  });
});

// research/36 §13: Preview, who a response is from, and "View my response".
test.describe('form view, research/36 §13', () => {
  const withCreatedBy = (): OutputBlockData[] => {
    const [database, ...rows] = blocks({ type: 'form' });
    const data = database.data as { schema: unknown[]; views: unknown[] };

    return [{
      ...database,
      data: {
        ...data,
        schema: [...data.schema, { id: 'p-by', name: 'Created by', type: 'createdBy', position: 'a3' }],
        views: [...data.views, { id: 'v2', name: 'Table', type: 'table', position: 'a1', sorts: [], filters: [], visibleProperties: [] }],
      },
    }, ...rows];
  };

  test('Preview names the respondent, its answer is a row they created, and "View my response" opens it full page', async ({ page }) => {
    // The chip and Created by both name the editor's user id.
    await mount(page, withCreatedBy(), 'forms', { user: 'u-ada', people: true });

    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = page.getByRole('dialog', { name: 'Preview' });

    await expect(preview.getByText('Submitting response as Ada Lovelace')).toBeVisible();
    await expect(preview.locator('[data-blok-database-form-access]')).toHaveCount(0);
    await preview.locator('[data-blok-database-form-question="p-title"]').getByRole('textbox').fill('FormResp');
    await preview.getByRole('button', { name: 'Submit' }).click();
    await expect(preview.locator('[data-blok-database-form-confirmation]')).toBeVisible();

    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.filter((block) => block.type === 'database-row'));
    const added = saved?.find((block) => (block.data as { properties: Record<string, unknown> }).properties['p-title'] === 'FormResp');

    expect(added?.createdBy).toBe('u-ada');
    // The builder's own form is untouched: it still asks its questions.
    await expect(page.locator('[data-blok-database-wrapper] [data-blok-database-form-confirmation]')).toHaveCount(0);

    await preview.getByRole('button', { name: 'View my response' }).click();
    await expect(preview).toHaveCount(0);
    const drawer = page.locator('[data-blok-database-drawer]');

    await expect(drawer).toHaveAttribute('data-peek-mode', 'full');
    await expect(drawer.locator('[data-blok-database-drawer-title]')).toHaveValue('FormResp');
    await expect(drawer.getByText('Ada Lovelace')).toBeVisible();
  });

  test('an anonymous form shows only the anonymous pill in Preview', async ({ page }) => {
    await mount(page, blocks({ type: 'form', form: { anonymous: true } }), 'forms', { user: 'u-ada', people: true });

    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = page.getByRole('dialog', { name: 'Preview' });

    await expect(preview.getByText('Submitting response anonymously')).toBeVisible();
    await expect(preview.getByText(/Submitting response as/)).toHaveCount(0);
  });
});

test.describe('form view, research/19 §3', () => {
  test('a new form view asks to auto-create questions; "Start from scratch" keeps only Name', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'forms');

    await page.getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('button', { name: 'Form', exact: true }).click();
    const prompt = page.getByRole('dialog', { name: 'Auto-create form questions based on existing properties?' });

    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'Create 2 questions' })).toBeVisible();
    await prompt.getByRole('button', { name: 'Start from scratch' }).click();

    await expect(prompt).toBeHidden();
    await expect(page.locator('[data-blok-database-form-question]')).toHaveCount(1);
    await expect(question(page, 'p-title')).toBeVisible();
  });

  test('"Share form" closes the form for everyone with "No access", and "Change" opens it again', async ({ page }) => {
    await mount(page, blocks({ type: 'form' }), 'forms');

    await expect(page.getByText('Only members at Personal can fill out this form.')).toBeVisible();
    await page.getByRole('button', { name: 'Share form' }).click();
    await expect(page.getByTestId('database-form-share-link')).toHaveValue('https://forms.example.test/f/1');
    await page.getByTestId('database-form-share-who').click();
    await page.getByTestId('database-form-share-who-closed').click();
    await page.keyboard.press('Escape');

    await expect(page.getByTestId('database-form-share')).toBeHidden();
    await expect(page.getByText('No one can fill out this form.')).toBeVisible();
    await page.getByTestId('database-form-access-change').click();
    await page.getByTestId('database-form-share-who').click();
    await page.getByTestId('database-form-share-who-workspace').click();
    await page.keyboard.press('Escape');

    await expect(page.getByText('Only members at Personal can fill out this form.')).toBeVisible();
    await expect(page.locator('[data-blok-database-form-closed]')).toHaveCount(0);
    await expect(question(page, 'p-title')).toBeVisible();
  });
});

test.describe('map view', () => {
  test('without a map style or host map it says a style is needed instead of drawing a fake map', async ({ page }) => {
    await mount(page, blocks({ type: 'map' }), 'none');

    await expect(page.locator('[data-blok-database-map-empty="no-style"]')).toHaveText('A map style is needed to show this map.');
  });

  // research/23 §5b: a green rule paints the pin rgb(70, 161, 113); an uncoloured pin stays #2383E2.
  test('paints a green rule\'s pin the measured green, in light and dark', async ({ page }) => {
    await mount(page, blocks({ type: 'map' }), 'map');
    const fills = (): Promise<string[]> => page.locator('[data-blok-database-map]').evaluate((map) => ['green', null].map((color) => {
      const pin = document.createElement('span');

      pin.setAttribute('data-blok-database-map-pin', '');
      if (color !== null) pin.setAttribute('data-color', color);
      map.appendChild(pin);
      const fill = getComputedStyle(pin, '::after').backgroundColor;

      pin.remove();

      return fill;
    }));

    await page.emulateMedia({ colorScheme: 'light' });
    expect(await fills()).toEqual(['rgb(70, 161, 113)', 'rgb(39, 131, 222)']);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect((await fills())[0]).toBe('rgb(70, 161, 113)');
    await page.emulateMedia({ colorScheme: 'light' });
  });

  // r9-notion item 4: Notion's marker box is 22x31.5 with the 22x26 drawing at its top, so the tip sits 5.5px over the map point.
  test('draws the pin at the top of a 31.5px marker box, as Notion', async ({ page }) => {
    await mount(page, blocks({ type: 'map' }), 'map');
    const boxes = await page.locator('[data-blok-database-map]').evaluate((map) => {
      const pin = document.createElement('span');

      pin.setAttribute('data-blok-database-map-pin', '');
      pin.style.position = 'absolute';
      map.appendChild(pin);
      const box = pin.getBoundingClientRect();
      const part = (which: '::before' | '::after'): { top: string; height: string } => {
        const style = getComputedStyle(pin, which);

        return { top: style.top, height: style.height };
      };
      const result = { width: box.width, height: box.height, rim: part('::before'), fill: part('::after') };

      pin.remove();

      return result;
    });

    expect(boxes).toEqual({ width: 22, height: 31.5, rim: { top: '0px', height: '26px' }, fill: { top: '0px', height: '26px' } });
  });

  test('the host draws the pins, and a pin opens its page in a center peek', async ({ page }) => {
    await mount(page, blocks({ type: 'map' }), 'map');

    await page.getByRole('button', { name: 'Pin HQ' }).click();

    await expect(page.locator('[data-blok-database-drawer]')).toHaveAttribute('data-peek-mode', 'center');
  });

  test('conditional color reaches the pins, and Height sizes the map', async ({ page }) => {
    await mount(page, blocks({
      type: 'map',
      mapHeight: 'large',
      colorRules: [{ id: 'c1', propertyId: 'p-title', operator: 'contains', value: 'HQ', color: 'red' }],
    }), 'map');

    await expect(page.getByRole('button', { name: 'Pin HQ' })).toHaveAttribute('data-color', 'red');
    expect((await page.locator('[data-blok-database-map-canvas]').boundingBox())?.height).toBe(600);
    expect(await page.evaluate(() => window.tier3Log)).toEqual([{ height: 600 }]);
  });

  test('Add pin mode adds a row named by the host geocoder, opens it and switches itself off', async ({ page }) => {
    await mount(page, blocks({ type: 'map' }), 'map');
    const addPin = page.getByRole('button', { name: 'Enable add pin mode' });

    await addPin.hover();
    await expect(page.getByTestId('tooltip')).toHaveText('Add pin');
    await addPin.click();
    await expect(page.getByRole('button', { name: 'Cancel add pin mode' })).toBeVisible();
    await page.getByRole('button', { name: 'Click map' }).click();

    await expect(page.locator('[data-blok-database-drawer]')).toHaveAttribute('data-peek-mode', 'center');
    await expect(page.getByRole('button', { name: 'Enable add pin mode' })).toBeVisible();
    await expect.poll(async () => (await savedRows(page)).map((row) => row.properties['p-title'])).toEqual(['HQ', '5 Avenue Anatole France']);
    expect((await savedRows(page))[1].properties['p-where']).toEqual({
      name: '5 Avenue Anatole France', address: '5 Avenue Anatole France, 75007 Paris, France', lat: 48.85, lon: 2.29,
    });
  });

  test('"No place (1)" lists the row without a place and opens it', async ({ page }) => {
    const data = blocks({ type: 'map' });

    data[0].content = ['r1', 'r2'];
    data.push({ id: 'r2', type: 'database-row', data: { position: 'a1', properties: { 'p-title': 'Nowhere' } } });
    await mount(page, data, 'map');

    await page.getByRole('button', { name: 'No place (1)' }).click();
    await expect(page.getByPlaceholder('Search for a page…')).toBeFocused();
    await page.getByRole('button', { name: 'Nowhere' }).click();

    await expect(page.locator('[data-blok-database-drawer]')).toBeVisible();

    // research/23 §5c: the list stays open under the page. One Escape = one layer.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-database-drawer]')).toBeHidden();
    // The list closed under the page may still be fading out, so look in the open popover only.
    await expect(page.locator('[data-blok-popover-opened="true"]').getByPlaceholder('Search for a page…')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByPlaceholder('Search for a page…')).toHaveCount(0);
  });

  test('a Place cell shows the name and hovers into a card with the address and the host mini-map', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'map');
    const place = cell(page, 'r1', 'p-where');

    await expect(place).toHaveText('Head office');
    await place.hover();

    await expect(page.getByTestId('tooltip-content')).toContainText('Head office');
    await expect(page.getByTestId('tooltip-content')).toContainText('Mini map');
  });

  test('the Place editor links to a Google Maps search in a new tab', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'map');
    await cell(page, 'r1', 'p-where').click();
    const link = page.getByRole('link', { name: 'Open in Google Maps' });

    await expect(link).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=Head%20office');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);

    await page.context().route('https://www.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>maps</p>' }));
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);

    await popup.waitForLoadState();
    expect(popup.url()).toBe('https://www.google.com/maps/search/?api=1&query=Head%20office');
    expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  });
});

test.describe('permissions', () => {
  test('without editContent nothing in the table writes: no add row, typing and Delete change nothing', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'readOnlyGate');

    await expect(page.locator('[data-blok-database-table-add-row]')).toHaveCount(0);
    await expect(page.locator('[data-blok-database-add-view]')).toHaveCount(0);
    await cell(page, 'r1', 'p-email').click();
    await page.keyboard.type('changed');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');

    expect((await savedRows(page))[0].properties['p-email']).toBe('hq@example.com');
  });
});

test.describe('comments', () => {
  test('a cell\'s hover Comment button opens the host\'s comments for it', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'comments');

    await cell(page, 'r1', 'p-email').hover();
    await cell(page, 'r1', 'p-email').getByRole('button', { name: 'Comment' }).click();

    expect(await page.evaluate(() => window.tier3Log)).toEqual([{ databaseId: 'db-1', rowId: 'r1', propertyId: 'p-email' }]);
  });

  // research/23 §157: a right-click opens the row menu; its Comment is the row's.
  test('a right-click on a cell opens the row menu, whose Comment opens the row\'s comments', async ({ page }) => {
    await mount(page, blocks({ type: 'table' }), 'comments');

    await cell(page, 'r1', 'p-email').click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Comment/ }).click();

    expect(await page.evaluate(() => window.tier3Log)).toEqual([{ databaseId: 'db-1', rowId: 'r1' }]);
  });
});
