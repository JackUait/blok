import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { BLOK_INTERFACE_SELECTOR, DATA_ATTR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { dragBetweenCharacters, pointAtCharacter, readTextSelectionState, seamBetweenInputs } from '../helpers/text-drag';
import type { TextSelectionState } from '../helpers/text-drag';
import { savedAsHtml } from '../helpers/saved-as-html';
import { historyKeys } from '../helpers/history-keys';
import { modKey } from '../helpers/mod-key';

const HOLDER_ID = 'blok';
const BLOCK_WRAPPER_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="block-wrapper"]`;

type EnginePaintProbe = {
  samples: { spans: boolean }[];
  reset: () => void;
  hostOf: (node: Node | null) => Element | null;
};

declare global {
  interface Window {
    blokInstance?: Blok;
    enginePaintProbe?: EnginePaintProbe;
    changedBlocks?: string[];
  }
}

/**
 * Records the document selection as the ENGINE leaves it, from a listener
 * registered before the editor's own so it sees the raw state rather than the
 * one the module has already put back. Deliberately built from nothing but DOM
 * APIs: it is the oracle the editor's paint decision is checked against, so
 * sharing production code would make the assertion circular.
 * @param page - the page to install the probe on
 */
const installEnginePaintProbe = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    if (window.enginePaintProbe !== undefined) {
      window.enginePaintProbe.reset();

      return;
    }

    const hostOf = (node: Node | null): Element | null => {
      if (node === null) {
        return null;
      }

      const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;

      return element?.closest('[contenteditable="true"]') ?? null;
    };

    const probe: EnginePaintProbe = {
      samples: [],
      reset: (): void => {
        probe.samples = [];
      },
      hostOf,
    };

    document.addEventListener('selectionchange', () => {
      const selection = document.getSelection();

      if (selection === null || selection.rangeCount === 0) {
        return;
      }

      const range = selection.getRangeAt(0);

      probe.samples.push({ spans: hostOf(range.startContainer) !== hostOf(range.endContainer) });
    });

    window.enginePaintProbe = probe;
  });
};

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);

    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlokWithBlocks = async (page: Page, blocks: OutputData['blocks'], withClearFormat = false): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder, blocks: blokBlocks, clears }) => {
    // The test page leaves this tool out. A non-literal specifier: the built bundle has no types here.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const extra = clears ? await import(toolsUrl) as Record<string, unknown> : {};
    const changed: string[] = [];

    window.changedBlocks = changed;
    const blok = new window.Blok({
      holder,
      data: { blocks: blokBlocks },
      onChange: (_api: unknown, event: CustomEvent<{ target: { id: string } }> | Array<CustomEvent<{ target: { id: string } }>>) => {
        changed.push(...[event].flat().map(({ detail }) => detail.target.id));
      },
      ...(clears ? { tools: { clearFormat: { class: extra.ClearFormat } } } : {}),
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, {
    holder: HOLDER_ID,
    blocks,
    clears: withClearFormat,
  });
};

const createParagraphs = (texts: string[]): OutputData['blocks'] => {
  return texts.map((text) => ({
    type: 'paragraph',
    data: { text },
  }));
};

const editableByIndex = (page: Page, index: number): Locator => {
  return page.locator(`:nth-match(${BLOCK_WRAPPER_SELECTOR} [contenteditable="true"], ${index + 1})`);
};

const readSelectionState = async (page: Page): Promise<TextSelectionState> => {
  return readTextSelectionState(page, BLOCK_WRAPPER_SELECTOR);
};

interface SavedText {
  type: string;
  text: string;
}

/** Type and text (a code block's code) of every saved block. */
const saveBlocks = async (page: Page): Promise<SavedText[]> => {
  const saved = await page.evaluate<OutputData>(async () => {
    if (window.blokInstance === undefined) {
      throw new Error('Blok instance is not ready');
    }

    return window.blokInstance.save();
  });

  return savedAsHtml(saved).blocks.map(({ type, data }) => {
    const { text, code } = data as { text?: string; code?: string };

    return { type, text: text ?? code ?? '' };
  });
};

const withoutLinkDefaults = (blocks: SavedText[]): SavedText[] =>
  blocks.map(({ type, text }) => ({ type, text: text.replace(/ (?:target|rel)="[^"]*"/g, '') }));

/** Selects from the end of the text `from` in the first block to the end of the text `to` in the last one. */
const selectText = async (page: Page, from: string, to: string): Promise<void> => {
  await page.evaluate(([start, end]) => {
    const hosts = [...document.querySelectorAll<HTMLElement>('[data-blok-testid="block-wrapper"] [contenteditable="true"]')];
    const pointAt = (host: HTMLElement | undefined, offset: number): [Node, number] => {
      const text = host === undefined ? null : document.createTreeWalker(host, NodeFilter.SHOW_TEXT).nextNode();

      if (text === null) {
        throw new Error('no text');
      }

      return [text, offset];
    };

    const range = document.createRange();

    range.setStart(...pointAt(hosts[0], start.length));
    range.setEnd(...pointAt(hosts.at(-1), end.length));
    hosts[0].focus();
    getSelection()?.removeAllRanges();
    // WebKit keeps a range over several blocks only when it is added whole.
    getSelection()?.addRange(range);
  }, [from, to] as const);
  await expect(page.getByTestId('inline-toolbar')).toBeVisible();
};

const selectedText = (page: Page): Promise<string | undefined> => page.evaluate(() => getSelection()?.getRangeAt(0).toString());

const linkSelectedText = async (page: Page, url: string): Promise<void> => {
  const input = page.getByTestId('inline-tool-input');

  await page.keyboard.press(`${await modKey(page)}+k`);
  await input.fill(url);
  await input.press('Enter');
  await expect(input).toBeHidden();
};

const saveTexts = async (page: Page): Promise<string[]> => {
  const saved = await page.evaluate<OutputData>(async () => {
    const blok = window.blokInstance;

    if (!blok) {
      throw new Error('Blok instance is not ready');
    }

    return blok.save();
  });

  return savedAsHtml(saved).blocks.map((block) => (block.data as { text?: string }).text ?? '');
};

const clipboardFromEvent = async (
  locator: Locator,
  eventName: 'copy' | 'cut'
): Promise<Record<string, string>> => {
  return locator.evaluate((element, type) => {
    return new Promise<Record<string, string>>((resolve) => {
      const store: Record<string, string> = {};
      const dataTransfer = new DataTransfer();
      const originalSetData = dataTransfer.setData.bind(dataTransfer);

      dataTransfer.setData = (format: string, data: string): void => {
        store[format] = data;
        originalSetData(format, data);
      };

      const event = new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      });

      if (event.clipboardData !== dataTransfer) {
        Object.defineProperty(event, 'clipboardData', {
          value: dataTransfer,
          writable: false,
          configurable: true,
        });
      }

      element.dispatchEvent(event);

      setTimeout(() => resolve(store), 50);
    });
  }, eventName);
};

const pasteInto = async (locator: Locator, data: Record<string, string>): Promise<void> => {
  await locator.evaluate((element: HTMLElement, pasteData: Record<string, string>) => {
    const pasteEvent = Object.assign(new Event('paste', {
      bubbles: true,
      cancelable: true,
    }), {
      clipboardData: {
        getData: (type: string): string => pasteData[type] ?? '',
        types: Object.keys(pasteData),
      },
    });

    element.dispatchEvent(pasteEvent);
  }, data);
};

/**
 * Firefox everywhere, and Chromium and WebKit on Linux, start their own drag of
 * the selected text on the first move, so the range never changes. macOS waits
 * for a held press first. CI runs on Linux, so these tests run on a Mac only.
 */
const dragsSelectedTextNatively = (browserName: string): boolean => browserName === 'firefox' || process.platform === 'linux';
const NATIVE_TEXT_DRAG = 'The browser drags the selected text natively';

test.describe('cross-block text selection', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('dragging across blocks keeps the character range instead of selecting whole blocks', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    const state = await readSelectionState(page);

    expect(state.selectedBlockCount).toBe(0);
    expect(state.rangeCount).toBe(1);
    expect(state.collapsed).toBe(false);
    expect(state.startBlock).toBe(0);
    expect(state.endBlock).toBe(2);
    expect(state.blockTexts).toStrictEqual(['block text', 'Second block text', 'Third ']);
  });

  test('a double-press drag extends by whole words past the first block, as Notion', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First paragraph with some words to drag.',
      'Second paragraph here.',
      'Third paragraph after.',
    ]));

    const press = await pointAtCharacter(editableByIndex(page, 0), 22);
    const inSecond = await pointAtCharacter(editableByIndex(page, 1), 10);
    const inThird = await pointAtCharacter(editableByIndex(page, 2), 2);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.move(inSecond.x, inSecond.y, { steps: 8 });

    expect((await readSelectionState(page)).blockTexts).toStrictEqual(['some words to drag.', 'Second paragraph']);

    await page.mouse.move(inThird.x, inThird.y, { steps: 8 });
    await page.mouse.up();

    expect((await readSelectionState(page)).blockTexts).toStrictEqual(['some words to drag.', 'Second paragraph here.', 'Third']);
  });

  test('a triple-press drag extends by whole blocks, as Notion', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First paragraph with some words to drag.',
      'Second paragraph here.',
      'Third paragraph after.',
    ]));

    const press = await pointAtCharacter(editableByIndex(page, 0), 22);
    const inSecond = await pointAtCharacter(editableByIndex(page, 1), 10);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await page.mouse.down({ clickCount: 3 });
    await page.mouse.move(inSecond.x, inSecond.y, { steps: 8 });
    await page.mouse.up({ clickCount: 3 });

    expect((await readSelectionState(page)).blockTexts).toStrictEqual(['First paragraph with some words to drag.', 'Second paragraph here.']);
  });

  test('crossing the seam between two blocks never flashes a whole-block share', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
      'Fourth block text',
    ]));

    /**
     * Pins every block boundary to a whole pixel. `MouseEvent.clientY` is an
     * integer, so the dead sliver between two hosts is only reachable by the
     * caret hit test when the boundary itself sits on one — on a fractionally
     * offset page the truncated y always lands inside a host and the sliver is
     * unreachable, which is what makes this bug look intermittent in the wild.
     */
    await page.evaluate((holder) => {
      const container = document.getElementById(holder);

      if (container !== null) {
        container.style.position = 'absolute';
        container.style.top = '100px';
        container.style.left = '40px';
        container.style.width = '600px';
      }
    }, HOLDER_ID);

    const start = await pointAtCharacter(editableByIndex(page, 0), 6);
    const overThird = await pointAtCharacter(editableByIndex(page, 2), 6);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(overThird.x, overThird.y, { steps: 8 });

    const seam = await seamBetweenInputs(editableByIndex(page, 2), editableByIndex(page, 3));
    const leaked: { y: number; blockTexts: string[] }[] = [];

    for (let y = seam.from; y <= seam.to; y += 0.25) {
      await page.mouse.move(overThird.x, y);

      const state = await readSelectionState(page);

      if (state.blockTexts.length > 3) {
        leaked.push({ y,
          blockTexts: state.blockTexts });
      }
    }

    await page.mouse.up();

    expect(leaked).toStrictEqual([]);
  });

  test('the selection paint is only taken over from engines that cannot paint the range', async ({ page }) => {
    await installEnginePaintProbe(page);
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await page.evaluate(() => window.enginePaintProbe?.reset());

    const start = await pointAtCharacter(editableByIndex(page, 0), 6);
    const end = await pointAtCharacter(editableByIndex(page, 2), 6);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();

    const verdict = await page.evaluate((attribute) => {
      const selection = document.getSelection();
      const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      const hostOf = window.enginePaintProbe?.hostOf ?? ((): Element | null => null);
      const samples = window.enginePaintProbe?.samples ?? [];
      const firstSpanning = samples.findIndex((sample) => sample.spans);

      return {
        spans: range !== null && hostOf(range.startContainer) !== hostOf(range.endContainer),
        /** WebKit reports both ends in the anchor host — and paints what it reports. */
        reportsOneHost: selection !== null && hostOf(selection.anchorNode) === hostOf(selection.focusNode),
        /** Firefox rewrites the range back to one host on every move of the drag. */
        engineRewrote: firstSpanning >= 0 && samples.slice(firstSpanning).some((sample) => !sample.spans),
        substituted: document.querySelector(`[${attribute}]`) !== null,
      };
    }, DATA_ATTR.crossSelection);

    expect(verdict.spans).toBe(true);

    /**
     * Substituting our own paint for the engine's is not free: an engine may
     * draw ::selection over the whole line box and a custom highlight over the
     * text box alone (Chromium does), so taking over where it was not needed
     * changes the height of the band the moment a drag leaves its first block.
     */
    expect(verdict.substituted).toBe(verdict.reportsOneHost || verdict.engineRewrote);
  });

  test('the multi-block toolbar does not open for a cross-block text selection', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 1),
        offset: 6 }
    );

    await expect(page.locator(`${BLOCK_WRAPPER_SELECTOR}[data-blok-selected="true"]`)).toHaveCount(0);
  });

  test('a drag from selected text keeps its toolbar open, as Notion', async ({ page, browserName }) => {
    test.skip(dragsSelectedTextNatively(browserName), NATIVE_TEXT_DRAG);
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
    ]));

    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 0),
        offset: 11 }
    );
    await expect(inlineToolbar).toBeVisible();

    const press = await pointAtCharacter(editableByIndex(page, 0), 8);
    const end = await pointAtCharacter(editableByIndex(page, 1), 17);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });

    await expect(inlineToolbar).toBeVisible();
    // The new range runs from the press point, not from the old words.
    await expect.poll(async () => (await readTextSelectionState(page, BLOCK_WRAPPER_SELECTOR)).blockTexts).toStrictEqual(['ock text', 'Second block text']);

    await page.mouse.up();
    await expect(inlineToolbar).toBeVisible();

    // Still clickable after the drag: the pointer passes through it only while the drag runs.
    await page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-item-name="bold"]`).click();
    await expect.poll(() => editableByIndex(page, 1).innerHTML()).toMatch(/<(b|strong)>Second block text<\/(b|strong)>/);
  });

  // r5-notion.md §5A: Notion's + and ⋮⋮ follow the block under the pointer through a plain text drag.
  test('the + and drag handle follow the block under the pointer through a plain text drag, as Notion', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox drags the selected text natively');
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    const handle = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`);
    const press = await pointAtCharacter(editableByIndex(page, 0), 3);
    const end = await pointAtCharacter(editableByIndex(page, 2), 8);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });

    const third = await page.locator(BLOCK_WRAPPER_SELECTOR).nth(2).boundingBox();

    await expect(handle).toBeVisible();
    await expect.poll(async () => {
      const box = await handle.boundingBox();

      return box !== null && third !== null && box.y >= third.y && box.y < third.y + third.height;
    }).toBe(true);
    await page.mouse.up();
  });

  // Notion's f2: after the release the + and ⋮⋮ stay beside the block under the pointer, next to the menu.
  test('after a plain text drag across blocks the + and drag handle stay beside the block under the pointer, as Notion', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox drags the selected text natively');
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    const handle = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`);
    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );
    const press = await pointAtCharacter(editableByIndex(page, 0), 3);
    const end = await pointAtCharacter(editableByIndex(page, 2), 8);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();
    await expect(inlineToolbar).toBeVisible();

    const third = await page.locator(BLOCK_WRAPPER_SELECTOR).nth(2).boundingBox();
    const actions = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="toolbar-actions"]`);

    // toBeVisible ignores opacity: a hidden gutter keeps its box.
    await expect(actions).toHaveAttribute('data-blok-opened', 'true');
    await expect.poll(() => actions.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect.poll(async () => {
      const box = await handle.boundingBox();

      return box !== null && third !== null && box.y >= third.y && box.y < third.y + third.height;
    }).toBe(true);
  });

  // Notion's f2: its turn-into row reads "Multiple Types" over a range across block types.
  test('the turn-into row reads Multiple Types over a range across block types, and the type over one type, as Notion', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox drags the selected text natively');
    const convertRow = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-item-name="convert-to"]`
    );
    const dragAcross = async (): Promise<void> => {
      const press = await pointAtCharacter(editableByIndex(page, 0), 3);
      const end = await pointAtCharacter(editableByIndex(page, 2), 8);

      await page.mouse.move(press.x, press.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 12 });
      await page.mouse.up();
    };

    await createBlokWithBlocks(page, [
      { type: 'paragraph', data: { text: 'First block text' } },
      { type: 'header', data: { text: 'Heading block text', level: 2 } },
      { type: 'paragraph', data: { text: 'Third block text' } },
    ]);
    await dragAcross();
    await expect(convertRow).toBeVisible();
    await expect(convertRow).toContainText('Multiple Types');

    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));
    await dragAcross();
    await expect(convertRow).toBeVisible();
    await expect(convertRow).toContainText('Text');
    await expect(convertRow).not.toContainText('Multiple Types');
  });

  // r6-notion-b item 26: the card stays where it opened for the whole drag.
  // gate r11: the column was read from a rect cached until a resize, so a moved editor left the card behind.
  test('across blocks the card follows a column that moved with no resize', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox drags the selected text natively');
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );
    const dragAcross = async (): Promise<void> => {
      const press = await pointAtCharacter(editableByIndex(page, 0), 3);
      const end = await pointAtCharacter(editableByIndex(page, 1), 8);

      await page.mouse.move(press.x, press.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 12 });
      await page.mouse.up();
      await expect(inlineToolbar).toBeVisible();
    };

    // The first card fills the cache with the column where it is now.
    await dragAcross();
    await page.keyboard.press('ArrowRight');
    await expect(inlineToolbar).toBeHidden();

    // The editor moves right; the window keeps its size.
    await page.evaluate((holder) => {
      const element = document.getElementById(holder);

      if (element !== null) {
        element.style.marginLeft = '160px';
      }
    }, HOLDER_ID);
    await dragAcross();
    await inlineToolbar.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));

    const width = (await inlineToolbar.boundingBox())?.width ?? 0;
    const expected = await page.evaluate((cardWidth) => {
      const content = document.querySelector('[data-blok-testid="block-content"]')?.getBoundingClientRect();
      const range = window.getSelection()?.getRangeAt(0).getBoundingClientRect();

      if (content === undefined || range === undefined) {
        throw new Error('No column or range');
      }
      const columnRight = content.right + 6;

      return columnRight + 16 + cardWidth <= window.innerWidth - 8
        ? { x: columnRight + 16, y: range.top - 3 }
        : { x: columnRight - 16 - cardWidth, y: range.bottom + 16 };
    }, width);

    await expect.poll(async () => {
      const box = await inlineToolbar.boundingBox();

      return box !== null && Math.abs(box.x - expected.x) <= 2 && Math.abs(box.y - expected.y) <= 2;
    }).toBe(true);
  });

  test('mid-drag the toolbar stays where it opened, then goes beside the column, as Notion', async ({ page, browserName }) => {
    test.skip(dragsSelectedTextNatively(browserName), NATIVE_TEXT_DRAG);
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
    ]));

    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 0),
        offset: 11 }
    );
    await expect(inlineToolbar).toBeVisible();
    // Measure after the entrance animation, which scales and shifts the card.
    await inlineToolbar.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));

    const opened = await inlineToolbar.boundingBox();
    const press = await pointAtCharacter(editableByIndex(page, 0), 8);
    const end = await pointAtCharacter(editableByIndex(page, 1), 17);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();

    await page.mouse.move(end.x, end.y, { steps: 12 });
    // Once the new range has reached the second line, the card would have moved by now.
    await expect.poll(async () => (await readTextSelectionState(page, BLOCK_WRAPPER_SELECTOR)).blockTexts).toStrictEqual(['ock text', 'Second block text']);
    await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    expect(await inlineToolbar.boundingBox()).toStrictEqual(opened);

    await page.mouse.up();

    // Notion: 16px past the column (its 720px block box), 3px above the range;
    // with no room there, 16px inside the column, 16px under the range.
    const expected = await page.evaluate(({ width }) => {
      const content = document.querySelector('[data-blok-testid="block-content"]')?.getBoundingClientRect();
      const range = window.getSelection()?.getRangeAt(0).getBoundingClientRect();

      if (content === undefined || range === undefined) {
        throw new Error('No column or range');
      }
      const columnRight = content.right + 6;
      const beside = columnRight + 16 + width <= window.innerWidth - 8;

      return beside
        ? { x: columnRight + 16, y: range.top - 3 }
        : { x: columnRight - 16 - width, y: range.bottom + 16 };
    }, { width: opened?.width ?? 0 });

    await expect.poll(async () => {
      const box = await inlineToolbar.boundingBox();

      return box !== null && Math.abs(box.x - expected.x) <= 2 && Math.abs(box.y - expected.y) <= 2;
    }).toBe(true);
  });

  test('a drag from selected text that the window cuts short leaves its toolbar clickable', async ({ page, browserName }) => {
    test.skip(dragsSelectedTextNatively(browserName), NATIVE_TEXT_DRAG);
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
    ]));

    const toolbarRoot = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"]`);

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 0),
        offset: 11 }
    );
    await expect(toolbarRoot).toBeVisible();

    const press = await pointAtCharacter(editableByIndex(page, 0), 8);
    const end = await pointAtCharacter(editableByIndex(page, 1), 17);

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await expect(toolbarRoot).toHaveAttribute('inert', '');

    // No mouseup follows a lost window or a context menu.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(toolbarRoot).not.toHaveAttribute('inert', '');
    await page.mouse.up();
  });

  test('Escape promotes the text selection to a selection of the same blocks', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 1),
        offset: 6 }
    );

    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );
    const selectedBlocks = page.locator(`${BLOCK_WRAPPER_SELECTOR}[data-blok-selected="true"]`);

    // The formatting toolbar opens a beat after the drag settles, and it is the
    // first of the two layers this test walks through. Pressing before it is up
    // promotes on the FIRST Escape and lets the second clear the selection
    // again, so wait for the layer to exist rather than racing it.
    await expect(inlineToolbar).toBeVisible();

    /**
     * One Escape dismisses exactly one layer: the formatting toolbar the
     * selection opened goes first, the selection itself second. Each press is
     * checked against the state it produced, because firing both back to back
     * cannot tell "the toolbar absorbed both" from "the selection was promoted
     * and then dropped" — the two read identically at the end.
     */
    await page.keyboard.press('Escape');

    await expect(inlineToolbar).toBeHidden();
    await expect(selectedBlocks).toHaveCount(0);

    await page.keyboard.press('Escape');

    await expect(selectedBlocks).toHaveCount(2);

    const state = await readSelectionState(page);

    expect(state.blockTexts).toStrictEqual([]);
  });

  /**
   * The drag arms a trailing 180ms selectionchange debounce, and webkit/firefox
   * re-clamp the cross-host range on mouseup, which arms it again. When that
   * timer fires after Escape has dismissed the toolbar, the selection is still
   * a live range, so every gate in the controller passes and the toolbar comes
   * back for a selection the user already dismissed it for. The next Escape
   * then spends itself closing the toolbar again instead of promoting.
   *
   * Dispatching the event by hand is the same input the engine delivers late,
   * without depending on how loaded the runner is.
   */
  test('a late selectionchange does not reopen the toolbar the user dismissed', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 1),
        offset: 6 }
    );

    const inlineToolbar = page.locator(
      `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="inline-toolbar"] [data-blok-testid="popover-container"]`
    );
    const selectedBlocks = page.locator(`${BLOCK_WRAPPER_SELECTOR}[data-blok-selected="true"]`);

    await expect(inlineToolbar).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(inlineToolbar).toBeHidden();

    // A fake clock drives the 180ms debounce to completion instead of waiting
    // on the wall clock, so the assertion does not depend on runner load.
    await page.clock.install({ time: new Date('2030-01-01T00:00:00Z') });

    await page.evaluate(() => {
      document.dispatchEvent(new Event('selectionchange'));
    });

    await page.clock.runFor(400);

    await expect(inlineToolbar).toBeHidden();

    await page.keyboard.press('Escape');

    await expect(selectedBlocks).toHaveCount(2);
  });

  test('copy serializes exactly the selected characters', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    const clipboard = await clipboardFromEvent(page.locator(BLOCK_WRAPPER_SELECTOR).first(), 'copy');

    expect(clipboard['text/plain']).toBe('block text\n\nSecond block text\n\nThird ');
  });

  test('Backspace replaces exactly the selected range and merges the endpoints', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    await page.keyboard.press('Backspace');

    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);
    expect(await saveTexts(page)).toStrictEqual(['First block text']);
  });

  test('inline formatting applies to exactly the selected characters in every block', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    await page.keyboard.press(`${await modKey(page)}+b`);

    const saved = await page.evaluate<OutputData>(async () => {
      const blok = window.blokInstance;

      if (!blok) {
        throw new Error('Blok instance is not ready');
      }

      return blok.save();
    });

    expect(savedAsHtml(saved).blocks.map((block) => (block.data as { text?: string }).text)).toStrictEqual([
      'First <strong>block text</strong>',
      '<strong>Second block text</strong>',
      '<strong>Third </strong>block text',
    ]);
  });

  test('inline code over several blocks keeps all the text', async ({ page }) => {
    const texts = ['First block text', 'Second block text', 'Third block text'];
    const mod = await modKey(page);

    await createBlokWithBlocks(page, createParagraphs(texts));
    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0), offset: 6 },
      { editable: editableByIndex(page, 2), offset: 6 }
    );

    await page.keyboard.press(`${mod}+e`);
    expect(await saveTexts(page)).toStrictEqual([
      'First <code>block text</code>',
      '<code>Second block text</code>',
      '<code>Third </code>block text',
    ]);

    await page.keyboard.press(`${mod}+e`);
    expect(await saveTexts(page)).toStrictEqual(texts);
  });

  test('clearing formatting over several blocks keeps all the text and tells the host about each block', async ({ page }) => {
    const texts = ['First <b>block</b> text', 'Second block text', 'Third <b>block</b> text', 'Fourth <b>block</b> text'];

    await createBlokWithBlocks(page, createParagraphs(texts), true);
    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0), offset: 6 },
      { editable: editableByIndex(page, 3), offset: 12 }
    );
    await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="clearFormat"]').click();

    await expect.poll(() => saveTexts(page)).toStrictEqual(texts.map((text) => text.replace(/<\/?b>/g, '')));
    await expect.poll(() => page.evaluate(() => new Set(window.changedBlocks).size)).toBe(4);
  });

  test('a link over several blocks links each part, skips a block without links, and undoes in one step', async ({ page }) => {
    const { undo } = await historyKeys(page);
    const texts = ['First <b>block</b> text', 'Second <a href="https://old.test">block</a> text', 'Fourth block text'];
    const link = (text: string): string => `<a href="https://x.test">${text}</a>`;
    const [first, second, last] = createParagraphs(texts);

    await createBlokWithBlocks(page, [first, second, { type: 'code', data: { code: 'let a = 1' } }, last]);
    const before = await saveBlocks(page);

    await selectText(page, 'First ', 'Fourth ');
    const selected = await selectedText(page);

    expect(selected).toContain('Second block text');

    await linkSelectedText(page, 'https://x.test');

    expect(withoutLinkDefaults(await saveBlocks(page))).toStrictEqual([
      { type: 'paragraph', text: `First ${link('<strong>block</strong> text')}` },
      { type: 'paragraph', text: link('Second block text') },
      before[2],
      { type: 'paragraph', text: `${link('Fourth ')}block text` },
    ]);
    expect(await selectedText(page)).toBe(selected);

    await page.keyboard.press(undo);
    await expect.poll(() => saveBlocks(page)).toStrictEqual(before);
  });

  test('a new address and "Remove link" over several blocks reach the links of each block, one undo each', async ({ page }) => {
    const { undo } = await historyKeys(page);
    const link = (text: string, href = 'https://old.test'): string => `<a href="${href}">${text}</a>`;
    const texts = [link('First block text'), `Second ${link('block')} text`, link('Third block text')];

    await createBlokWithBlocks(page, createParagraphs(texts));
    const before = await saveBlocks(page);

    await selectText(page, 'First ', 'Third ');
    await linkSelectedText(page, 'https://new.test');
    const after = withoutLinkDefaults(await saveBlocks(page)).map(({ text }) => text);

    expect(after).toStrictEqual([
      `${link('First ')}${link('block text', 'https://new.test')}`,
      link('Second block text', 'https://new.test'),
      `${link('Third ', 'https://new.test')}${link('block text')}`,
    ]);
    await page.keyboard.press(undo);
    await expect.poll(() => saveBlocks(page)).toStrictEqual(before);

    await selectText(page, 'First ', 'Third ');
    await page.keyboard.press(`${await modKey(page)}+k`);
    await expect(page.getByTestId('inline-tool-input')).toBeVisible();
    await expect(page.getByTestId('inline-tool-title-input')).toBeHidden();
    await page.getByTestId('inline-tool-remove-link').click();

    expect(withoutLinkDefaults(await saveBlocks(page)).map(({ text }) => text)).toStrictEqual([
      `${link('First ')}block text`,
      'Second block text',
      `Third ${link('block text')}`,
    ]);
    await page.keyboard.press(undo);
    await expect.poll(() => saveBlocks(page)).toStrictEqual(before);
  });

  /**
   * The replacement is several Yjs writes (two truncations, the middle-block
   * removals, the merge). They must land inside one capture window, or a single
   * Cmd+Z would leave the document half-deleted.
   */
  test('the whole replacement undoes in one step', async ({ page }) => {
    const texts = [ 'First block text', 'Second block text', 'Third block text' ];

    await createBlokWithBlocks(page, createParagraphs(texts));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    await page.keyboard.press('Backspace');
    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);

    await page.keyboard.press((await historyKeys(page)).undo);

    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(3);
    expect(await saveTexts(page)).toStrictEqual(texts);
  });

  test('cut copies the selected characters and removes them', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    const clipboard = await clipboardFromEvent(page.locator(BLOCK_WRAPPER_SELECTOR).first(), 'cut');

    expect(clipboard['text/plain']).toBe('block text\n\nSecond block text\n\nThird ');

    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);
    expect(await saveTexts(page)).toStrictEqual([ 'First block text' ]);
  });

  test('pasting replaces exactly the selected range', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    await pasteInto(editableByIndex(page, 0), { 'text/plain': 'PASTED' });

    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);
    expect(await saveTexts(page)).toStrictEqual([ 'First PASTEDblock text' ]);
  });

  test('typing replaces exactly the selected range', async ({ page }) => {
    await createBlokWithBlocks(page, createParagraphs([
      'First block text',
      'Second block text',
      'Third block text',
    ]));

    await dragBetweenCharacters(
      page,
      { editable: editableByIndex(page, 0),
        offset: 6 },
      { editable: editableByIndex(page, 2),
        offset: 6 }
    );

    await page.keyboard.type('X');

    await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);
    expect(await saveTexts(page)).toStrictEqual(['First Xblock text']);
  });

  test.describe('with a middle block that is off the page', () => {
    const texts = ['First block text', 'Second block text', 'Third block text'];

    test.beforeEach(async ({ page }) => {
      await createBlokWithBlocks(page, createParagraphs(texts));
      await dragBetweenCharacters(
        page,
        { editable: editableByIndex(page, 0), offset: 6 },
        { editable: editableByIndex(page, 2), offset: 6 }
      );
      await page.locator(BLOCK_WRAPPER_SELECTOR).nth(1).evaluate((holder) => holder.remove());
    });

    test('a cut copies it, removes it, and one undo brings it back', async ({ page }) => {
      const clipboard = await clipboardFromEvent(page.locator(BLOCK_WRAPPER_SELECTOR).first(), 'cut');

      expect(clipboard['text/plain']).toBe('block text\n\nSecond block text\n\nThird ');
      await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(1);
      expect(await saveTexts(page)).toStrictEqual(['First block text']);

      await page.keyboard.press((await historyKeys(page)).undo);

      await expect(page.locator(BLOCK_WRAPPER_SELECTOR)).toHaveCount(3);
      expect(await saveTexts(page)).toStrictEqual(texts);
    });

    test('a mark reaches it too', async ({ page }) => {
      await page.keyboard.press(`${await modKey(page)}+b`);

      expect(await saveTexts(page)).toStrictEqual([
        'First <strong>block text</strong>',
        '<strong>Second block text</strong>',
        '<strong>Third </strong>block text',
      ]);
    });
  });
});
