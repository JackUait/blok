// spec: moving through the "/" menu restyles a few rows, not the whole menu
import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled, STYLE_MARK_END, STYLE_MARK_START } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PARAGRAPH_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`;
const TOOLBOX_SELECTOR = '[data-blok-testid="toolbox-popover"]';
const TOOLBOX_CARD_SELECTOR = `${TOOLBOX_SELECTOR} [data-blok-testid="popover-container"]`;

/** An editor with every tool the bundle exports, so the menu is full size. */
const createEditor = async (page: Page, extraBlocks: unknown[] = []): Promise<void> => {
  await page.evaluate(async ({ holder, extra }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const exports = window.Blok as unknown as Record<string, unknown>;
    const tools = Object.fromEntries(Object.entries(exports)
      .filter(([, value]) => typeof value === 'function' && 'toolbox' in value)
      .map(([name, value]) => [name.charAt(0).toLowerCase() + name.slice(1), { class: value }]));
    const blok = new window.Blok({ holder, tools, data: { blocks: [{ type: 'paragraph', data: { text: '' } }, ...extra] } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, extra: extraBlocks });
};

/** Waits two frames, so the style recalc a key scheduled has run. */
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const menuSize = (page: Page): Promise<number> =>
  page.locator(TOOLBOX_SELECTOR).evaluate(menu => menu.querySelectorAll('*').length);

/** Styles one restyle of the whole open menu costs: an inherited custom property on its root. */
const fullPass = (page: Page): Promise<number> => countStyled(page, async () => {
  await page.locator(TOOLBOX_SELECTOR).evaluate((menu) => {
    (menu as HTMLElement).style.setProperty('--blok-restyle-probe', '1');
    document.body.getBoundingClientRect();
    (menu as HTMLElement).style.removeProperty('--blok-restyle-probe');
  });
  await settle(page);
}).then(styled => styled / 2);

const openMenu = async (page: Page): Promise<void> => {
  await page.keyboard.type('/');
  await expect(page.locator(TOOLBOX_CARD_SELECTOR)).toBeVisible();
  await settle(page);
};

/** Hovers a row so the preview card mounts in the body after the menu, then closes the menu. */
const showPreviewCardThenClose = async (page: Page): Promise<void> => {
  const card = await page.locator(TOOLBOX_CARD_SELECTOR).boundingBox();

  if (card === null) {
    throw new Error('the menu card has no box');
  }

  await page.mouse.move(card.x + card.width + 40, card.y + 40);
  await page.mouse.move(card.x + card.width / 2, card.y + 40);
  await expect(page.getByTestId('toolbox-preview')).toBeAttached();
  await page.mouse.move(card.x + card.width + 40, card.y + 40);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  // A menu still fading out is re-inserted on reopen, as that cuts its fade.
  await expect.poll(() => page.locator(TOOLBOX_SELECTOR).evaluate(menu => menu.getAnimations({ subtree: true }).length)).toBe(0);

  expect(await page.evaluate(() => document.body.lastElementChild?.getAttribute('data-blok-testid'))).toBe('toolbox-preview');
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('"/" menu restyle', () => {
  test('an arrow key restyles far fewer elements than the menu holds', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await page.keyboard.type('/');
    await expect(page.locator(TOOLBOX_CARD_SELECTOR)).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await settle(page);

    const size = await menuSize(page);

    expect(size).toBeGreaterThan(200);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('ArrowDown');
      await settle(page);
    });

    // A `:has()` rule with a featureless subject restyles every row on each
    // focus move.
    expect(styled).toBeLessThan(size / 2);
  });

  test('opening and closing the menu never restyles the other text fields of the page', async ({ page }) => {
    const count = 300;

    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await settle(page);

    const cycle = async (): Promise<void> => {
      await openMenu(page);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Backspace');
      await settle(page);
    };
    const alone = await countStyled(page, cycle);

    await page.locator(PARAGRAPH_SELECTOR).first().evaluate((field, copies) => {
      const extra = Array.from({ length: copies }, () => {
        const copy = document.createElement('div');

        copy.contentEditable = 'true';
        copy.setAttribute('data-blok-placeholder-active', 'x');
        copy.setAttribute('data-placeholder', 'x');

        return copy;
      });

      field.closest('[data-blok-interface]')?.append(...extra);
    }, count);
    await settle(page);

    expect(await countStyled(page, cycle)).toBeLessThan(alone + count / 2);
  });

  test('typing a filter letter restyles the menu at most twice', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const pass = await fullPass(page);
    const styled = await countStyled(page, async () => {
      await page.keyboard.type('h');
      await settle(page);
    });

    // Rows changing visibility and the size clone each cost about one pass.
    expect(styled).toBeLessThan(pass * 2.5);
  });

  test('typing a filter letter on a page with math restyles the rows that change, not the menu', async ({ page }) => {
    await createEditor(page);
    // Math loads Chrome's MathML sheet. Its nth-child rules then make every
    // child insert under a parent with a sibling rule restyle that parent's
    // whole subtree.
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<math><mi>x</mi></math>');
    });
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);
    await page.keyboard.type('h');
    await settle(page);

    const pass = await fullPass(page);
    const styled = await countStyled(page, async () => {
      await page.keyboard.type('e');
      await settle(page);
    });

    // A whole-list restyle or a size clone is one pass each.
    expect(styled).toBeLessThan(pass * 0.6);
  });

  test('Escape on a filtered menu restyles well under one menu pass', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const unfiltered = await page.locator(`${TOOLBOX_SELECTOR} [role="option"]:visible`).count();

    await page.keyboard.type('he');
    await settle(page);

    const pass = await fullPass(page);

    // Count from the key to the end of the frame it paints. The menu clears
    // its filter later, when the page is idle.
    await page.evaluate((end) => {
      document.addEventListener('keydown', () => {
        requestAnimationFrame(() => {
          const channel = new MessageChannel();

          channel.port1.onmessage = () => console.timeStamp(end);
          channel.port2.postMessage(null);
        });
      }, { capture: true, once: true });
    }, STYLE_MARK_END);
    const styled = await countStyled(page, async () => {
      await page.evaluate((start) => console.timeStamp(start), STYLE_MARK_START);
      await page.keyboard.press('Escape');
      await settle(page);
    }, { marked: true });

    // Clearing the filter on a closing menu measured its thumb and its size.
    expect(styled).toBeLessThan(pass * 0.5);

    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await settle(page);
    await openMenu(page);

    expect(await page.locator(`${TOOLBOX_SELECTOR} [role="option"]:visible`).count()).toBe(unfiltered);
  });

  test('the first open of a page restyles the menu at most twice', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await settle(page);
    // The toolbox measures its menu when the page goes idle.
    await page.evaluate(() => new Promise<void>(resolve => requestIdleCallback(() => requestIdleCallback(() => resolve()))));

    const styled = await countStyled(page, async () => {
      await openMenu(page);
    });
    const pass = await fullPass(page);

    // The closed menu's first style, which its fade-in starts from, and the
    // open state cost one pass each. Each style read between two menu writes
    // costs one more, and so does the size clone.
    expect(styled).toBeLessThan(pass * 2.5);
  });

  test('the first open of a page restyles well under one menu pass', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await settle(page);
    await page.evaluate(() => new Promise<void>(resolve => requestIdleCallback(() => requestIdleCallback(() => resolve()))));

    // Mounted closed at idle, it must still be hidden from assistive tech.
    await expect(page.getByRole('listbox')).toHaveCount(0);

    const styled = await countStyled(page, async () => {
      await openMenu(page);
    });
    const pass = await fullPass(page);

    // A menu first inserted at the keydown styles every row there.
    expect(styled).toBeLessThan(pass * 0.5);
    await expect(page.getByRole('listbox')).toHaveCount(1);
  });

  test('reopening the menu restyles it at most once', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const pass = await fullPass(page);

    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await settle(page);

    const styled = await countStyled(page, async () => {
      await openMenu(page);
    });

    // Only the open state may restyle the menu: it stays mounted while
    // closed, and its size is still the one measured last time.
    expect(styled).toBeLessThan(pass * 1.5);
  });

  test('Escape restyles the menu at most once', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await settle(page);
    await openMenu(page);

    const pass = await fullPass(page);
    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Escape');
      await settle(page);
    });

    // The size clone and the thumb measure on a closing menu were one more
    // pass each.
    expect(styled).toBeLessThan(pass * 1.5);
  });

  test('Escape restyles well under one menu pass', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await settle(page);
    await openMenu(page);

    const pass = await fullPass(page);
    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Escape');
      await settle(page);
    });

    // An inherited property flipped on the card, or a `data-state` rule with a
    // test id subject, restyles the whole menu.
    expect(styled).toBeLessThan(pass * 0.5);
  });

  test('Escape restyles only blocks that can show a placeholder', async ({ page }) => {
    const escapeCost = async (extraBlocks: unknown[]): Promise<number> => {
      await gotoTestPage(page);
      await createEditor(page, extraBlocks);
      await page.locator(PARAGRAPH_SELECTOR).first().click();
      await openMenu(page);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Backspace');
      await settle(page);
      await openMenu(page);

      return countStyled(page, async () => {
        await page.keyboard.press('Escape');
        await settle(page);
      });
    };
    const codeBlocks = Array.from({ length: 60 }, () => ({ type: 'code', data: { code: 'let a = 1;', language: 'javascript' } }));

    const alone = await escapeCost([]);
    const withCode = await escapeCost(codeBlocks);

    // The toolbox-opened flag on the wrapper restyles every descendant that
    // has the first attribute of the placeholder rules' last compound.
    // Close-motion frames vary the count by a few dozen.
    expect(withCode - alone).toBeLessThan(codeBlocks.length);
  });

  test('reopening restyles well under one menu pass', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const pass = await fullPass(page);

    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await settle(page);

    const styled = await countStyled(page, async () => {
      await openMenu(page);
    });

    expect(styled).toBeLessThan(pass * 0.5);
  });

  test('reopening after the preview card showed restyles well under one menu pass', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const pass = await fullPass(page);

    await showPreviewCardThenClose(page);

    const styled = await countStyled(page, async () => {
      await openMenu(page);
    });

    // Moving the menu back to the end of the body styles every row anew.
    expect(styled).toBeLessThan(pass * 0.5);
  });

  test('reopening after the preview card showed runs no transition on the menu root', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);
    await showPreviewCardThenClose(page);

    // Read on the first frame after the key, before a 120ms transition could end.
    await page.evaluate((selector) => {
      const w = window as unknown as { firstFrame?: Promise<string[]> };

      w.firstFrame = new Promise((resolve) => {
        window.addEventListener('keydown', () => {
          requestAnimationFrame(() => {
            const root = document.querySelector(selector);

            resolve(root === null ? ['no menu'] : root.getAnimations().map(a => a instanceof CSSTransition ? a.transitionProperty : 'other'));
          });
        }, { capture: true, once: true });
      });
    }, TOOLBOX_SELECTOR);
    await openMenu(page);

    // A re-inserted menu starts with no transition. One kept in place must match it.
    expect(await page.evaluate(() => (window as unknown as { firstFrame?: Promise<string[]> }).firstFrame)).toEqual([]);
  });

  test('the pointer entering or leaving the menu restyles a few elements', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const pass = await fullPass(page);
    const card = await page.locator(TOOLBOX_CARD_SELECTOR).boundingBox();

    if (card === null) {
      throw new Error('the menu card has no box');
    }
    const inside = { x: card.x + card.width / 2, y: card.y + 40 };
    const outside = { x: card.x + card.width + 40, y: card.y + 40 };

    await page.mouse.move(outside.x, outside.y);
    await settle(page);

    const entering = await countStyled(page, async () => {
      await page.mouse.move(inside.x, inside.y);
      await settle(page);
    });
    const leaving = await countStyled(page, async () => {
      await page.mouse.move(outside.x, outside.y);
      await settle(page);
    });

    // Chrome keeps one :hover invalidation set for every rule. A `:hover > *`
    // subject, or a subject every row carries (`svg`, a row part), restyles
    // all of it under the hovered card.
    expect(entering).toBeLessThan(pass * 0.1);
    expect(leaving).toBeLessThan(pass * 0.1);
  });

  test('a closed menu takes no pointer where its rows were', async ({ page }) => {
    await createEditor(page);
    await page.locator(PARAGRAPH_SELECTOR).click();
    await openMenu(page);

    const points = await page.locator(TOOLBOX_SELECTOR).evaluate(menu =>
      [ ...menu.querySelectorAll('[role="option"], [role="menuitem"]') ].slice(0, 12).map((row) => {
        const rect = row.getBoundingClientRect();

        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }));
    const hits = (): Promise<boolean[]> => page.locator(TOOLBOX_SELECTOR).evaluate((menu, list) =>
      list.map(({ x, y }) => menu.contains(document.elementFromPoint(x, y))), points);

    expect(points.length).toBeGreaterThan(5);
    expect(await hits()).toEqual(points.map(() => true));

    await page.keyboard.press('Escape');
    await settle(page);

    expect(await hits()).toEqual(points.map(() => false));
  });
});
