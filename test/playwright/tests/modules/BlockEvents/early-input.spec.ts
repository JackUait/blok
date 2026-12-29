/**
 * What a person does between a host's switch to editing and the arrival of its
 * code. Keys, clipboard and selection differ by browser, so this runs in all three.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData, ToolConstructable } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../../helpers/ensure-build';
import { EDITING_KIT, holdBack } from '../../helpers/hold-back';
import { modKey } from '../../helpers/mod-key';
import { openSyncRoom, type SyncRoom } from '../../helpers/sync-room';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const WORDS = ['Alpha', 'Beta', 'Gamma', 'Delta'].map((text, index): OutputBlockData => ({ id: 'abcd'[index], type: 'paragraph', data: { text } }));

const openForReading = async (page: Page): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    const holder = document.body.appendChild(document.createElement('div'));

    window.blokInstance = new window.Blok({ holder, readOnly: true, data: { blocks } });
    await window.blokInstance.isReady;
  }, WORDS);
};

/** Starts the switch to editing without waiting for it. */
const startEditing = (page: Page): Promise<void> => page.evaluate(() => {
  Object.assign(window, { switched: window.blokInstance?.readOnly.toggle(false) });
});

const editingStarted = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { switched: Promise<boolean> }).switched);

const block = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

test.describe('Before the editing code is in', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.describe('keys made while the editing code downloads give what they give on a page that can be edited', () => {
    const CASES: Array<{ name: string; from: [string, number]; to?: [string, number]; keys: string[]; after?: string; texts: string[]; copied?: string }> = [
      { name: 'an arrow, then a letter', from: ['b', 2], keys: ['ArrowRight', 'y'], texts: ['Alpha', 'Betya', 'Gamma', 'Delta'] },
      { name: 'Shift and an arrow, then Backspace', from: ['b', 2], keys: ['Shift+ArrowRight', 'Backspace'], texts: ['Alpha', 'Bea', 'Gamma', 'Delta'] },
      { name: 'select all, then a letter', from: ['b', 2], keys: ['Mod+a', 'y'], texts: ['Alpha', 'y', 'Gamma', 'Delta'] },
      { name: 'cut, then a letter', from: ['b', 1], to: ['b', 3], keys: ['ControlOrMeta+x', 'y'], texts: ['Alpha', 'Bya', 'Gamma', 'Delta'], copied: 'et' },
      { name: 'Backspace over three blocks', from: ['a', 2], to: ['c', 3], keys: ['Backspace'], texts: ['Alma', 'Delta'] },
      { name: 'a letter over three blocks', from: ['a', 2], to: ['c', 3], keys: ['y'], texts: ['Alyma', 'Delta'] },
      { name: 'cut over three blocks', from: ['a', 2], to: ['c', 3], keys: ['ControlOrMeta+x'], texts: ['Alma', 'Delta'], copied: 'pha\n\nBeta\n\nGam' },
      { name: 'only a click', from: ['b', 2], keys: [], after: 'y', texts: ['Alpha', 'Beyta', 'Gamma', 'Delta'] },
      { name: 'only a selection', from: ['b', 1], to: ['b', 3], keys: [], after: 'y', texts: ['Alpha', 'Bya', 'Gamma', 'Delta'] },
      { name: 'only a drag over three blocks', from: ['a', 2], to: ['c', 3], keys: [], after: 'y', texts: ['Alyma', 'Delta'] },
      { name: 'a letter, then undo', from: ['b', 2], keys: ['y', 'Mod+z'], texts: ['Alpha', 'Beta', 'Gamma', 'Delta'] },
    ];

    const placeOf = (page: Page, [id, offset]: [string, number]): Promise<{ x: number; y: number }> => block(page, id).evaluate((holder, at) => {
      const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const text = walker.nextNode() ?? holder;

      range.setStart(text, at);
      range.collapse(true);
      const { left, top, height } = range.getBoundingClientRect();

      return { x: left, y: top + height / 2 };
    }, offset);

    CASES.forEach(({ name, from, to, keys, after, texts, copied }) => {
      test(name, async ({ page }) => {
        const release = await holdBack(page, EDITING_KIT);

        await openForReading(page);
        await page.evaluate(() => {
          window.addEventListener('cut', (event) => {
            Object.assign(window, { copied: event.clipboardData?.getData('text/plain') });
          });
          // The page's own keys are stopped before they get there, so the event is watched from the start.
          const { setData } = DataTransfer.prototype;

          DataTransfer.prototype.setData = function keep(type: string, value: string): void {
            if (type === 'text/plain' && !('copied' in window)) {
              Object.assign(window, { copied: value });
            }
            setData.call(this, type, value);
          };
        });
        await startEditing(page);
        const start = await placeOf(page, from);
        const end = await placeOf(page, to ?? from);

        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 3 });
        await page.mouse.move(end.x, end.y, { steps: 3 });
        await page.mouse.up();
        const mod = await modKey(page);

        await keys.reduce((before, key) => before.then(() => page.keyboard.press(key.replace('Mod', mod))), Promise.resolve());
        await expect(page.locator('[data-blok-tool="paragraph"]')).toHaveText(WORDS.map(({ data }) => String(data.text)));

        release();
        expect(await editingStarted(page)).toBe(false);
        await page.keyboard.type(after ?? '');
        await expect(page.locator('[data-blok-tool="paragraph"]')).toHaveText(texts);
        expect(await page.evaluate(() => Reflect.get(window, 'copied') as unknown)).toBe(copied);
      });
    });
  });

  test.describe('a file dropped while the editing code downloads lands where it lands on a page that can be edited', () => {
    const text = (id: string, parent?: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });
    const BLOCKS: OutputBlockData[] = [
      text('start'),
      { id: 'row', type: 'list', data: { text: 'row', style: 'unordered' }, content: ['inner'] },
      { id: 'inner', type: 'list', data: { text: 'inner', style: 'unordered', depth: 1 }, parent: 'row' },
      { id: 'columns', type: 'column_list', data: {}, content: ['left', 'right'] },
      { id: 'left', type: 'column', data: {}, parent: 'columns', content: ['inLeft'] },
      text('inLeft', 'left'),
      { id: 'right', type: 'column', data: {}, parent: 'columns', content: ['inRight', 'underRight'] },
      text('inRight', 'right'),
      text('underRight', 'right'),
      { id: 'toggle', type: 'toggle', data: { text: 'toggle', isOpen: true }, content: ['inToggle', 'underToggle'] },
      text('inToggle', 'toggle'),
      text('underToggle', 'toggle'),
      { id: 'table', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['cell'] }, { blocks: ['nextCell'] }]] }, content: ['cell', 'nextCell'] },
      text('cell', 'table'),
      text('nextCell', 'table'),
      text('end'),
    ];
    /** Where the pointer is: a block, how far in from its text's start, and up from its bottom. */
    const PLACES: Array<{ name: string; over: string; x: number; fromBottom: number; parent: string | undefined }> = [
      { name: 'into a nested list row', over: 'inner', x: 200, fromBottom: 4, parent: 'inner' },
      { name: 'beside a nested list row', over: 'inner', x: -20, fromBottom: 4, parent: 'row' },
      { name: 'in a column', over: 'inRight', x: 60, fromBottom: 4, parent: 'right' },
      { name: 'in a toggle', over: 'inToggle', x: 60, fromBottom: 4, parent: 'toggle' },
      { name: 'in a table cell', over: 'cell', x: 20, fromBottom: 4, parent: 'table' },
      { name: 'above a plain block', over: 'end', x: 60, fromBottom: 34, parent: undefined },
    ];

    const openPage = async (page: Page, readOnly: boolean): Promise<void> => {
      await page.goto(TEST_PAGE_URL);
      await page.waitForFunction(() => typeof window.Blok === 'function');
      await page.evaluate(async ([blocks, isRead]) => {
        // A variable keeps TypeScript from resolving the built file.
        const toolsUrl = '/dist/tools.mjs';
        const { Paragraph, List, ColumnList, Column, Toggle, Table, Image } = await import(toolsUrl) as Record<string, ToolConstructable>;
        const uploadByFile = (): Promise<{ url: string }> => Promise.resolve({ url: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=' });
        const holder = document.body.appendChild(document.createElement('div'));

        window.blokInstance = new window.Blok({
          holder,
          readOnly: isRead,
          tools: { paragraph: Paragraph, list: List, column_list: ColumnList, column: Column, toggle: Toggle, table: Table, image: { class: Image, config: { uploader: { uploadByFile } } } },
          data: { blocks },
        });
        await window.blokInstance.isReady;
      }, [BLOCKS, readOnly] as const);
      // A toggle opens closed.
      await page.getByRole('button', { name: 'Expand' }).click();
      await expect(block(page, 'inToggle')).toBeVisible();
    };
    const drag = (page: Page, { over, x, fromBottom }: typeof PLACES[number], types: string[]): Promise<void> => page.evaluate(([id, dx, up, events]) => {
      const row = document.querySelector(`[data-blok-id="${id}"]`);

      row?.scrollIntoView({ block: 'center' });
      const field = row?.querySelector('[contenteditable]') ?? row;
      const clientX = (field?.getBoundingClientRect().left ?? 0) + dx;
      const clientY = (row?.getBoundingClientRect().bottom ?? 0) - up;
      const dataTransfer = new DataTransfer();

      dataTransfer.items.add(new File(['x'], 'picture.png', { type: 'image/png' }));
      events.forEach((type) => document.elementFromPoint(clientX, clientY)?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX, clientY })));
    }, [over, x, fromBottom, types] as const);
    /** Every block and its parent, in order. A block the editor made has no name of its own. */
    const tree = (page: Page): Promise<string[]> => page.evaluate(async (known) => {
      const saved = await window.blokInstance?.save();

      return (saved?.blocks ?? []).map(({ id = '', type, parent }) => `${known.includes(id) ? id : type} in ${parent ?? 'page'}`);
    }, BLOCKS.map(({ id = '' }) => id));
    const hasPicture = (page: Page): Promise<void> => expect.poll(async () => (await tree(page)).filter((line) => line.startsWith('image')).length).toBe(1);

    PLACES.forEach((place) => {
      test(place.name, async ({ page }) => {
        await openPage(page, false);
        await drag(page, place, ['dragover', 'drop']);
        await hasPicture(page);
        const wanted = await tree(page);

        expect(wanted).toContain(`image in ${place.parent ?? 'page'}`);

        const release = await holdBack(page, EDITING_KIT);

        await openPage(page, true);
        await startEditing(page);
        await drag(page, place, ['dragover', 'drop']);
        await expect(page.locator('[data-blok-tool="image"]')).toHaveCount(0);
        release();
        expect(await editingStarted(page)).toBe(false);
        await hasPicture(page);
        expect(await tree(page)).toEqual(wanted);

        // Held still over the page when the code comes, and dropped with no further move.
        const releaseAgain = await holdBack(page, EDITING_KIT);

        await openPage(page, true);
        await startEditing(page);
        await drag(page, place, ['dragover']);
        releaseAgain();
        await editingStarted(page);
        await drag(page, place, ['drop']);
        await hasPicture(page);
        expect(await tree(page)).toEqual(wanted);
      });
    });
  });

  test('text typed into a tool that ignores read-only is kept by the switch', async ({ page }) => {
    const release = await holdBack(page, EDITING_KIT);

    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async () => {
      class OwnText {
        public static isReadOnlySupported = true;
        private readonly field = document.createElement('div');

        constructor({ data }: { data: { text?: string } }) {
          this.field.contentEditable = 'true';
          this.field.setAttribute('data-blok-testid', 'own');
          this.field.textContent = data.text ?? '';
        }

        public render(): HTMLElement {
          return this.field;
        }

        public save(): { text: string } {
          return { text: this.field.textContent ?? '' };
        }
      }
      const holder = document.body.appendChild(document.createElement('div'));
      const own: unknown = OwnText;

      window.blokInstance = new window.Blok({
        holder,
        readOnly: true,
        tools: { own: { class: own as ToolConstructable } },
        data: { blocks: [{ id: 'own', type: 'own', data: { text: 'Hello' } }] },
      });
      await window.blokInstance.isReady;
    });
    await startEditing(page);
    await page.getByTestId('own').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await page.getByTestId('own').evaluate((field) => {
      field.append(' said');
      // eslint-disable-next-line internal-playwright/no-direct-event-dispatch -- dictation sends no keys
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    release();
    expect(await editingStarted(page)).toBe(false);

    await expect(page.getByTestId('own')).toContainText('said');
    await expect(page.getByTestId('own')).toContainText('typed');
    await expect.poll(() => page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks))).toMatch(/Hello.*(typed.*said|said.*typed)/);
  });

  test.describe('in a room that takes the right to write away and gives it back', () => {
    const mayWrite = async (page: Page, room: SyncRoom, write: boolean): Promise<void> => {
      room.mayWrite(write);
      await page.waitForFunction((blocked) => {
        const modules: unknown = Reflect.get(window.blokInstance ?? {}, 'module');
        const session: unknown = typeof modules === 'object' && modules !== null ? Reflect.get(modules, 'collaboration') : null;

        return typeof session === 'object' && session !== null && Reflect.get(session, 'isEditingBlocked') === blocked;
      }, !write);
    };

    /** Opens the room for reading with one line, asks for editing, and types a letter into it. */
    const typeEarly = async (page: Page, room: SyncRoom): Promise<() => void> => {
      const writer = await page.context().newPage();
      const open = async (target: Page, readOnly: boolean): Promise<void> => {
        await target.goto(TEST_PAGE_URL);
        await target.waitForFunction(() => typeof window.Blok === 'function');
        await target.evaluate(async ({ server, reading }) => {
          const holder = document.body.appendChild(document.createElement('div'));

          window.blokInstance = new window.Blok({ holder, server, readOnly: reading, collaboration: { doc: 'page', user: { name: 'Newcomer' } } });
          await window.blokInstance.isReady;
        }, { server: room.url, reading: readOnly });
      };

      await open(writer, false);
      await writer.locator('[data-blok-tool="paragraph"][contenteditable="true"]').first().click();
      await writer.keyboard.type('Beta');
      await expect.poll(room.text).toContain('Beta');
      await writer.close();

      const release = await holdBack(page, EDITING_KIT);

      await open(page, true);
      await expect(page.getByText('Beta', { exact: true })).toBeVisible();
      await startEditing(page);
      await page.getByText('Beta', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('y');

      return release;
    };

    const expectText = async (page: Page, room: SyncRoom, text: string): Promise<void> => {
      await expect(page.locator('[data-blok-tool="paragraph"]')).toHaveText([text]);
      await expect.poll(room.text).toContain(`"${text}"`);
    };

    test('all before the code is in', async ({ page }) => {
      const room = await openSyncRoom();

      try {
        const release = await typeEarly(page, room);

        await mayWrite(page, room, false);
        await page.keyboard.press('x');
        await mayWrite(page, room, true);
        release();
        expect(await editingStarted(page)).toBe(false);
        await page.keyboard.press('z');
        await expectText(page, room, 'Betayz');
      } finally {
        await room.close();
      }
    });

    test('and gives it back after the code is in', async ({ page }) => {
      const room = await openSyncRoom();

      try {
        const release = await typeEarly(page, room);

        await mayWrite(page, room, false);
        release();
        expect(await editingStarted(page)).toBe(true);
        await page.keyboard.press('x');
        await expect(page.locator('[data-blok-tool="paragraph"]')).toHaveText(['Beta']);
        await mayWrite(page, room, true);
        await expectText(page, room, 'Betay');
        await page.keyboard.press('z');
        await expectText(page, room, 'Betayz');
      } finally {
        await room.close();
      }
    });

    test('once what was typed is in', async ({ page }) => {
      const room = await openSyncRoom();

      try {
        const release = await typeEarly(page, room);

        release();
        expect(await editingStarted(page)).toBe(false);
        await expectText(page, room, 'Betay');
        await mayWrite(page, room, false);
        await page.keyboard.press('x');
        await mayWrite(page, room, true);
        await page.keyboard.press('z');
        await expectText(page, room, 'Betayz');
      } finally {
        await room.close();
      }
    });

    ['invalid-update', 'read-only'].forEach((code) => {
      test(`and refuses the early letter for good (${code})`, async ({ page }) => {
        const room = await openSyncRoom();

        try {
          const release = await typeEarly(page, room);

          await mayWrite(page, room, false);
          await mayWrite(page, room, true);
          room.refuseNext(code);
          release();
          await editingStarted(page);
          await expect.poll(room.refusalWaits).toBe(false);
          if (code === 'read-only') {
            await mayWrite(page, room, false);
            await mayWrite(page, room, true);
          }
          // The page takes the room's text again and opens: the refused letter does not come back.
          const line = page.locator('[data-blok-tool="paragraph"][contenteditable="true"]');

          await expect(line).toHaveText(['Beta']);
          await line.click();
          await page.keyboard.press('End');
          await page.keyboard.press('z');
          await expectText(page, room, 'Betaz');
        } finally {
          await room.close();
        }
      });
    });
  });

  [undefined, false].forEach((loader) => {
    test(`a room is ready, and shows its text, only once it can be edited (loader: ${String(loader)})`, async ({ page }) => {
      const release = await holdBack(page, EDITING_KIT);
      const room = await openSyncRoom();

      try {
        await page.goto(TEST_PAGE_URL);
        await page.waitForFunction(() => typeof window.Blok === 'function');
        await page.evaluate(({ server, loader: given }) => {
          const holder = document.body.appendChild(document.createElement('div'));
          const states: string[] = [];

          Object.assign(window, { states });
          window.blokInstance = new window.Blok({ holder, server, collaboration: { doc: 'page', user: { name: 'Newcomer' } }, ...(given === false ? { loader: false } : {}) });
          void window.blokInstance.isReady.then(() => states.push('ready'));
        }, { server: room.url, loader });
        // eslint-disable-next-line playwright/no-wait-for-timeout -- long enough for the room to answer, and then nothing may show
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => Reflect.get(window, 'states') as unknown)).toEqual([]);
        await expect(page.locator('[data-blok-id]')).toHaveCount(0);

        release();
        await expect(page.locator('[data-blok-collab="connected"]')).toHaveCount(1);
        await page.locator('[data-blok-tool="paragraph"][contenteditable="true"]').first().click();
        await page.keyboard.type('First');
        await expect.poll(room.text).toContain('First');
      } finally {
        await room.close();
      }
    });
  });
});
