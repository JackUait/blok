import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import {
  BLOK_INTERFACE_SELECTOR,
  MODIFIER_KEY,
  selectionChangeDebounceTimeout
} from '../../../../src/components/constants';

const HOLDER_ID = 'blok';
const BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="block-wrapper"]`;
const SETTINGS_BUTTON_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`;
const CONVERT_TO_OPTION_SELECTOR = '[data-blok-testid="popover-item"][data-blok-item-name="convert-to"]';
const NESTED_POPOVER_SELECTOR = '[data-blok-nested="true"] [data-blok-testid="popover-container"]';
const POPOVER_CONTAINER_SELECTOR = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const DEFAULT_WAIT_TIMEOUT = 5_000;
const BLOCK_TUNES_WAIT_BUFFER = 500;

type SerializableToolConfig = {
  className?: string;
  classCode?: string;
  config?: Record<string, unknown>;
};

type CreateBlokOptions = {
  data?: OutputData;
  tools?: Record<string, SerializableToolConfig>;
};

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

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
    container.style.border = '1px dotted #388AE5';

    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, options: CreateBlokOptions = {}): Promise<void> => {
  const { data = null, tools = {} } = options;

  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  const serializedTools = Object.entries(tools).map(([name, tool]) => ({
    name,
    className: tool.className ?? null,
    classCode: tool.classCode ?? null,
    config: tool.config ?? {},
  }));

  await page.evaluate(
    async ({ holder, data: initialData, serializedTools: toolsConfig }) => {
      const blokConfig: Record<string, unknown> = {
        holder: holder,
      };

      if (initialData) {
        blokConfig.data = initialData;
      }

      if (toolsConfig.length > 0) {
        const resolvedTools = toolsConfig.reduce<
          Record<string, { class: unknown } & Record<string, unknown>>
        >((accumulator, { name, className, classCode, config }) => {
          let toolClass: unknown = null;

          if (className) {
            // Handle dot notation (e.g., 'Blok.Header')
            toolClass = className.split('.').reduce(
              (obj: unknown, key: string) => (obj as Record<string, unknown>)?.[key],
              window
            ) ?? null;
          }

          if (!toolClass && classCode) {
            // eslint-disable-next-line no-new-func -- Required for dynamic tool instantiation in tests
            const createToolClass = new Function('code', `return (${classCode});`);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call -- Function constructor returns `Function`, unsafe call is necessary for dynamic instantiation
            toolClass = createToolClass(classCode) as unknown;
          }

          if (!toolClass) {
            throw new Error(`Tool "${name}" is not available globally`);
          }

          return {
            ...accumulator,
            [name]: {
              class: toolClass,
              ...config,
            },
          };
        }, {});

        blokConfig.tools = resolvedTools;
      }

      const blok = new window.Blok(blokConfig);

      window.blokInstance = blok;
      await blok.isReady;
    },
    {
      holder: HOLDER_ID,
      data,
      serializedTools,
    }
  );
};

const waitForBlockTunesPopover = async (
  page: Page,
  timeout = DEFAULT_WAIT_TIMEOUT
): Promise<void> => {
  const popover = page.locator(POPOVER_CONTAINER_SELECTOR);

  await expect(popover).toHaveCount(1);
  await popover.waitFor({
    state: 'visible',
    timeout,
  });
};

const focusFirstBlock = async (page: Page): Promise<void> => {
  const block = page.locator(BLOCK_SELECTOR);

  await expect(block).toHaveCount(1);
  await expect(block).toBeVisible();
  await block.click();
};

const openBlockTunesViaToolbar = async (page: Page): Promise<void> => {
  await focusFirstBlock(page);

  const settingsButton = page.locator(SETTINGS_BUTTON_SELECTOR);

  await expect(settingsButton).toBeVisible();
  await settingsButton.click();
  await waitForBlockTunesPopover(page);
};

const openBlockTunesViaShortcut = async (page: Page): Promise<void> => {
  await focusFirstBlock(page);
  await page.keyboard.press(`${MODIFIER_KEY}+/`);
  await waitForBlockTunesPopover(
    page,
    selectionChangeDebounceTimeout + BLOCK_TUNES_WAIT_BUFFER
  );
};

const toolWithoutConversionExportClass = (): string => `
(() => {
  return class ToolWithoutConversionExport {
    constructor({ data }) {
      this.data = data ?? { text: 'Some text' };
    }

    static get conversionConfig() {
      return {
        import: 'text',
      };
    }

    render() {
      const element = document.createElement('div');

      element.contentEditable = 'true';
      element.textContent = this.data?.text ?? '';

      return element;
    }

    save(element) {
      return {
        text: element.innerHTML,
      };
    }
  };
})()
`;

const toolWithToolboxVariantsClass = (): string => `
(() => {
  return class TestTool {
    constructor({ data }) {
      this.data = data ?? { text: 'Some text', level: 1 };
    }

    static get conversionConfig() {
      return {
        import: 'text',
        export: 'text',
      };
    }

    static get toolbox() {
      return [
        {
          title: 'Title 1',
          icon: 'Icon1',
          data: {
            level: 1,
          },
        },
        {
          title: 'Title 2',
          icon: 'Icon2',
          data: {
            level: 2,
          },
        },
      ];
    }

    render() {
      const element = document.createElement('div');

      element.textContent = this.data?.text ?? 'Some text';

      return element;
    }

    save() {
      return {
        text: this.data?.text ?? 'Some text',
        level: this.data?.level ?? 1,
      };
    }
  };
})()
`;

const toolWithCustomTuneClass = (): string => `
(() => {
  return class TestTool {
    constructor({ data }) {
      this.data = data ?? { text: 'Some text', level: 1 };
    }

    static get toolbox() {
      return [
        {
          title: 'Title 1',
          icon: 'Icon1',
          data: {
            level: 1,
          },
        },
      ];
    }

    render() {
      const element = document.createElement('div');

      element.textContent = this.data?.text ?? 'Some text';

      return element;
    }

    save() {
      return {
        text: this.data?.text ?? 'Some text',
        level: this.data?.level ?? 1,
      };
    }

    renderSettings() {
      return {
        icon: 'Icon',
        title: 'Tune',
        onActivate: () => {},
      };
    }
  };
})()
`;

const isSelectionInsideBlock = async (page: Page, selector: string): Promise<boolean> => {
  return await page.evaluate(({ blockSelector }) => {
    const block = document.querySelector(blockSelector);
    const selection = window.getSelection();

    if (!block || !selection || selection.rangeCount === 0) {
      return false;
    }

    const range = selection.getRangeAt(0);

    return block.contains(range.startContainer);
  }, { blockSelector: selector });
};

test.describe('ui.block-tunes', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test.describe('keyboard interactions', () => {
    test('keeps block content when pressing Enter on first focused item', async ({ page }) => {
      await createBlok(page, {
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      // Block settings opens without auto-focus; navigate to first item
      await page.keyboard.press('ArrowDown');

       
      const firstItem = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"]`).first();

      await expect(firstItem).toHaveAttribute('data-blok-focused', 'true');

      // Press Enter on the first focused item
      await page.keyboard.press('Enter');

      const paragraph = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="block-wrapper"][data-blok-component="paragraph"]`);

      await expect(paragraph).toHaveCount(1);
      await expect(paragraph).toHaveText('Some text');
    });

    test('keeps block selection when pressing Enter on a block tune', async ({ page }) => {
      await createBlok(page, {
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      // Block settings opens without auto-focus; navigate to first item
      await page.keyboard.press('ArrowDown');

       
      const firstItem = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"]`).first();

      await expect(firstItem).toHaveAttribute('data-blok-focused', 'true');

      // Press Enter on the first focused item
      await page.keyboard.press('Enter');

      const block = page.locator(BLOCK_SELECTOR);

      await expect(block).toHaveCount(1);
      await expect(block).toHaveAttribute('data-blok-selected', 'true');
    });
  });

  test.describe('convert to', () => {
    test('shows available tools when conversion is possible', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const convertToOption = page
        .locator('[data-blok-popover]:not([data-blok-testid="toolbox-popover"])')
        .getByTestId('popover-item')
        .filter({ hasText: 'Turn into' });

      await expect(convertToOption).toBeVisible();

      // dispatchEvent instead of hover() because the nested popover that opens
      // overlaps the trigger item and fails Playwright's actionability check
      await convertToOption.dispatchEvent('mouseover');

      await expect(
        page.locator(`[data-blok-nested="true"] [data-blok-item-name="header-2"]`)
      ).toBeVisible();
    });

    test('keeps the submenu reachable across the padding band between the trigger row and the submenu', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const convertToOption = page.locator(CONVERT_TO_OPTION_SELECTOR);
      const nestedPopover = page.locator(NESTED_POPOVER_SELECTOR);
      const container = page.locator(POPOVER_CONTAINER_SELECTOR);

      // The menu scales in on open. Boxes read mid-animation do not match where
      // the submenu lands, so wait for it to settle first.
      await container.evaluate((el) => Promise.all(
        el.getAnimations({ subtree: true }).map((animation) => animation.finished)
      ));

      const triggerBox = await convertToOption.boundingBox();

      if (triggerBox === null) {
        throw new Error('Expected the trigger row to be laid out');
      }

      await page.mouse.move(triggerBox.x + (triggerBox.width / 2), triggerBox.y + (triggerBox.height / 2));
      await expect(nestedPopover).toBeVisible();

      const nestedBox = await nestedPopover.boundingBox();

      if (nestedBox === null) {
        throw new Error('Expected the submenu to be laid out');
      }

      // Just under the trigger row, near its submenu side: inside the menu but
      // on neither the trigger nor the submenu, as a pointer heading for a
      // lower submenu item passes.
      const offPoint = {
        x: triggerBox.x + triggerBox.width - 8,
        y: triggerBox.y + triggerBox.height + 2,
      };

      const offPointHits = await page.evaluate(({ point, triggerSelector, nestedSelector, containerSelector }) => {
        const hit = document.elementFromPoint(point.x, point.y);

        return {
          trigger: (hit?.closest(triggerSelector) ?? null) !== null,
          submenu: (hit?.closest(nestedSelector) ?? null) !== null,
          menu: (hit?.closest(containerSelector) ?? null) !== null,
        };
      }, {
        point: offPoint,
        triggerSelector: CONVERT_TO_OPTION_SELECTOR,
        nestedSelector: NESTED_POPOVER_SELECTOR,
        containerSelector: POPOVER_CONTAINER_SELECTOR,
      });

      expect(offPointHits).toStrictEqual({ trigger: false, submenu: false, menu: true });

      await page.mouse.move(offPoint.x, offPoint.y);

      // Still standing: the grace period is what makes the submenu catchable.
      await expect(nestedPopover).toBeVisible();

      await page.mouse.move(nestedBox.x + 20, nestedBox.y + (nestedBox.height / 2));

      await expect(nestedPopover).toBeVisible();
      await expect(
        page.locator(`[data-blok-nested="true"] [data-blok-item-name="header-2"]`)
      ).toBeVisible();
    });

    test('keeps the six-dots settings toggler visible while the tunes menu is open', async ({ page }) => {
      await createBlok(page, {
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      await expect(page.locator(POPOVER_CONTAINER_SELECTOR)).toBeVisible();
      // The handle the menu belongs to must stay on screen (Notion parity):
      // hiding it makes the menu look detached and shifts the toolbar layout.
      await expect(page.locator(SETTINGS_BUTTON_SELECTOR)).toBeVisible();
    });

    test('locks page scroll while the tunes menu is open and releases it on close', async ({ page }) => {
      await createBlok(page, {
        data: {
          blocks: Array.from({ length: 40 }, (_, i) => ({
            type: 'paragraph',
            data: {
              text: `Paragraph ${i}`,
            },
          })),
        },
      });

      // Open the menu on the first block (the shared helper asserts a
      // single-block document, so inline the steps for this 40-block doc).
      const firstBlock = page.locator(BLOCK_SELECTOR).first();

      await firstBlock.click();

      const settingsButton = page.locator(SETTINGS_BUTTON_SELECTOR);

      await expect(settingsButton).toBeVisible();
      await settingsButton.click();
      await expect(page.locator(POPOVER_CONTAINER_SELECTOR)).toBeVisible();

      // The body carries the scroll lock while the menu is open, so wheel
      // input cannot scroll the page away from the anchored menu.
      await expect(page.locator('[data-blok-scroll-locked]')).toBeAttached();

      const scrollBefore = await page.evaluate(() => window.scrollY);

      await page.mouse.wheel(0, 400);
      // Give a potential (buggy) scroll two frames to happen before asserting.
      await page.evaluate(async () => new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));

      const scrollAfter = await page.evaluate(() => window.scrollY);

      expect(scrollAfter).toBe(scrollBefore);

      await page.keyboard.press('Escape');
      await expect(page.locator(POPOVER_CONTAINER_SELECTOR)).toBeHidden();
      await expect(page.locator('[data-blok-scroll-locked]')).not.toBeAttached();
    });

    test('convert to submenu stays on-screen when block settings hugs the left edge', async ({ page }) => {
      // Regression: the BlockSettings popover opens with placeLeftOfAnchor,
      // which clamps its left edge to the viewport's left when the anchor
      // sits near the origin. The nested convert-to submenu used to mirror
      // the parent's openLeft attribute and render at a negative x
      // coordinate (fully off-screen). See
      // src/components/utils/popover/popover-nested-position.ts.
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const convertToOption = page.locator(
        `${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`
      );

      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await page.keyboard.press('ArrowRight');

      const nestedPopover = page.locator(NESTED_POPOVER_SELECTOR);

      await expect(nestedPopover).toBeVisible();

      const position = await nestedPopover.evaluate((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();

        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        };
      });

      expect(position.left).toBeGreaterThanOrEqual(0);
      expect(position.right).toBeLessThanOrEqual(position.viewportWidth);
      expect(position.top).toBeGreaterThanOrEqual(0);
      expect(position.bottom).toBeLessThanOrEqual(position.viewportHeight);
    });

    test('convert to submenu has a minimum width of 200px', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const convertToOption = page
        .locator('[data-blok-popover]:not([data-blok-testid="toolbox-popover"])')
        .getByTestId('popover-item')
        .filter({ hasText: 'Turn into' });

      await convertToOption.dispatchEvent('mouseover');

      const nestedPopover = page.locator(NESTED_POPOVER_SELECTOR);

      await expect(nestedPopover).toBeVisible();

      const width = await nestedPopover.evaluate((el) => (el as HTMLElement).offsetWidth);

      expect(width).toBeGreaterThanOrEqual(200);
    });

    test('hides convert option when there is nothing to convert to', async ({ page }) => {
      await createBlok(page, {
        tools: {
          testTool: {
            classCode: toolWithoutConversionExportClass(),
          },
        },
        data: {
          blocks: [
            {
              type: 'testTool',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      await expect(page.locator(CONVERT_TO_OPTION_SELECTOR)).toHaveCount(0);
    });

    test('hides convert option when export is not configured', async ({ page }) => {
      await createBlok(page, {
        tools: {
          testTool: {
            classCode: toolWithoutConversionExportClass(),
          },
        },
        data: {
          blocks: [
            {
              type: 'testTool',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      await expect(page.locator(CONVERT_TO_OPTION_SELECTOR)).toHaveCount(0);
    });

    test('filters out options with identical data', async ({ page }) => {
      await createBlok(page, {
        tools: {
          testTool: {
            classCode: toolWithToolboxVariantsClass(),
          },
        },
        data: {
          blocks: [
            {
              type: 'testTool',
              data: {
                text: 'Some text',
                level: 1,
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const convertToOption = page
        .locator('[data-blok-popover]:not([data-blok-testid="toolbox-popover"])')
        .getByTestId('popover-item')
        .filter({ hasText: 'Turn into' });

      // dispatchEvent instead of hover() because the nested popover that opens
      // overlaps the trigger item and fails Playwright's actionability check
      await convertToOption.dispatchEvent('mouseover');

      await expect(
        page
          .locator(`[data-blok-nested="true"] [data-blok-item-name="testTool"]`)
          .filter({ hasText: 'Title 1' })
      ).toHaveCount(0);

      await expect(
        page
          .locator(`[data-blok-nested="true"] [data-blok-item-name="testTool"]`)
          .filter({ hasText: 'Title 2' })
      ).toBeVisible();
    });

    test('converts block and leaves the new block selected, with no caret', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const convertToOption = page
        .locator('[data-blok-popover]:not([data-blok-testid="toolbox-popover"])')
        .getByTestId('popover-item')
        .filter({ hasText: 'Turn into' });

      // dispatchEvent instead of hover() because the nested popover that opens
      // overlaps the trigger item and fails Playwright's actionability check
      await convertToOption.dispatchEvent('mouseover');

      const header2Option = page.locator(`[data-blok-nested="true"] [data-blok-item-name="header-2"]`);

      await expect(header2Option).toBeVisible();
      await header2Option.click();

      const headerBlock = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="header"]`);

      await expect(headerBlock).toHaveText('Some text');
      // Notion leaves the result block-selected after Turn into.
      await expect(page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="header"][data-blok-selected="true"]`)).toHaveCount(1);
      expect(
        await isSelectionInsideBlock(
          page,
          `${BLOK_INTERFACE_SELECTOR} [data-blok-component="header"]`
        )
      ).toBe(false);
    });
  });

  test.describe('tunes order', () => {
    test('renders block-specific tunes before common tunes', async ({ page }) => {
      await createBlok(page, {
        tools: {
          testTool: {
            classCode: toolWithCustomTuneClass(),
          },
        },
        data: {
          blocks: [
            {
              type: 'testTool',
              data: {
                text: 'Some text',
                level: 1,
              },
            },
          ],
        },
      });

      await openBlockTunesViaToolbar(page);

      const popoverContainer = page.locator(POPOVER_CONTAINER_SELECTOR);

      await expect(popoverContainer).toHaveCount(1);

      const popoverItems = popoverContainer.locator('[data-blok-testid="popover-item"]:not([data-blok-hidden="true"])');
      const itemsCount = await popoverItems.count();

      expect(itemsCount).toBeGreaterThan(1);

       
      await expect(popoverItems.first()).toContainText('Tune');
    });
  });

  test.describe('keyboard navigation', () => {
    test('navigates through tune options with ArrowDown and ArrowUp', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const popoverItems = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"]:not([data-blok-hidden="true"])`);
      const itemsCount = await popoverItems.count();

      expect(itemsCount).toBeGreaterThan(1);

       
      const firstVisibleItem = popoverItems.first();

      // Block settings opens without auto-focus; navigate to first item
      await page.keyboard.press('ArrowDown');
      await expect(firstVisibleItem).toHaveAttribute('data-blok-focused', 'true');

      // Navigate down to second item
      await page.keyboard.press('ArrowDown');

      await expect(firstVisibleItem).not.toHaveAttribute('data-blok-focused', 'true');
       
      await expect(popoverItems.nth(1)).toHaveAttribute('data-blok-focused', 'true');

      // Navigate back up to first item
      await page.keyboard.press('ArrowUp');

      await expect(firstVisibleItem).toHaveAttribute('data-blok-focused', 'true');
    });

    test('activates focused tune option with Enter key', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      // Navigate to convert-to option
      const convertToOption = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`);

      await expect(convertToOption).toBeVisible();

      // Focus the convert-to option using keyboard
      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await expect(convertToOption).toHaveAttribute('data-blok-focused', 'true');

      // Press Enter to activate (opens nested popover)
      await page.keyboard.press('Enter');

      // Nested popover should appear
      await expect(page.locator(NESTED_POPOVER_SELECTOR)).toBeVisible();
    });

    test('opens nested popover with ArrowRight on focused item with children', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const convertToOption = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`);

      await expect(convertToOption).toBeVisible();

      // Focus the convert-to option
      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      // Press ArrowRight to open nested popover
      await page.keyboard.press('ArrowRight');

      await expect(page.locator(NESTED_POPOVER_SELECTOR)).toBeVisible();
    });

    test('closes nested popover with ArrowLeft and returns focus to parent', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const convertToOption = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`);

      // Focus and open nested popover
      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await page.keyboard.press('ArrowRight');

      await expect(page.locator(NESTED_POPOVER_SELECTOR)).toBeVisible();

      // Press ArrowLeft to close nested popover
      await page.keyboard.press('ArrowLeft');

      await expect(page.locator(NESTED_POPOVER_SELECTOR)).toHaveCount(0);

      // Parent item should be focused again
      await expect(convertToOption).toHaveAttribute('data-blok-focused', 'true');
    });

    test('navigates within nested popover using arrow keys', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const convertToOption = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`);

      // Open nested popover
      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await page.keyboard.press('ArrowRight');

      const nestedPopover = page.locator(NESTED_POPOVER_SELECTOR);

      await expect(nestedPopover).toBeVisible();

      // Navigate within nested popover
      const nestedItems = nestedPopover.locator('[data-blok-testid="popover-item"]');
      const nestedItemsCount = await nestedItems.count();

      expect(nestedItemsCount).toBeGreaterThan(0);

      await page.keyboard.press('ArrowDown');

      await expect(nestedItems.first()).toHaveAttribute('data-blok-focused', 'true');

      if (nestedItemsCount > 1) {
        await page.keyboard.press('ArrowDown');
        // eslint-disable-next-line playwright/no-conditional-expect -- need to check second item, conditionally
        await expect(nestedItems.nth(1)).toHaveAttribute('data-blok-focused', 'true');
      }
    });

    test('closes block tunes popover with Escape key', async ({ page }) => {
      await createBlok(page, {
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const popoverContainer = page.locator(POPOVER_CONTAINER_SELECTOR);

      await expect(popoverContainer).toBeVisible();

      await page.keyboard.press('Escape');

      await expect(popoverContainer).toHaveCount(0);
    });

    test('selects tool in nested popover with Enter and converts block', async ({ page }) => {
      await createBlok(page, {
        tools: {
          header: {
            className: 'Blok.Header',
          },
        },
        data: {
          blocks: [
            {
              type: 'paragraph',
              data: {
                text: 'Some text',
              },
            },
          ],
        },
      });

      await openBlockTunesViaShortcut(page);

      const convertToOption = page.locator(`${POPOVER_CONTAINER_SELECTOR} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`);

      // Navigate to and open nested popover
      while (!await convertToOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await page.keyboard.press('ArrowRight');

      const nestedPopover = page.locator(NESTED_POPOVER_SELECTOR);

      await expect(nestedPopover).toBeVisible();

      // Navigate to header option and select it
      const headerOption = nestedPopover.locator('[data-blok-item-name="header-2"]');

      await expect(headerOption).toBeVisible();

      while (!await headerOption.getAttribute('data-blok-focused')) {
        await page.keyboard.press('ArrowDown');
      }

      await page.keyboard.press('Enter');

      // Block should be converted to header
      const headerBlock = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="header"]`);

      await expect(headerBlock).toHaveText('Some text');
    });
  });
});

