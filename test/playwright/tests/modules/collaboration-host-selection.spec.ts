import { expect, test, type Page } from '@playwright/test';

import {
  gotoCollabPage,
  holdCollabDocFrames,
  mountCollabEditor,
  releaseCollabDocFrames,
  seedDocument,
} from '../helpers/collab';

type Place = 'field' | 'text' | 'shadow field' | 'other editor';

/** Selects "plan" in a part of the page that is not the editor under test, and focuses it where it can take focus. */
const selectWords = (page: Page, place: Place): Promise<void> => page.evaluate(async (where) => {
  const box = document.createElement('div');

  box.id = 'host-box';
  document.body.prepend(box);

  if (where === 'field' || where === 'shadow field') {
    const field = document.createElement('input');

    field.value = 'plan';
    (where === 'field' ? box : box.attachShadow({ mode: 'open' })).append(field);
    field.focus();
    field.select();

    return;
  }

  if (where === 'other editor') {
    const other = new window.Blok({ holder: box,
      data: { blocks: [{ type: 'paragraph',
        data: { text: 'plan' } }] } });

    await other.isReady;
  } else {
    box.textContent = 'plan';
  }

  const words = where === 'text' ? box : box.querySelector<HTMLElement>('[contenteditable="true"]');

  if (words === null) {
    throw new Error('nothing to select');
  }
  words.focus();
  document.getSelection()?.selectAllChildren(words);
}, place);

/** What a person sees selected there, and whether the focus is still there. */
const readWords = (page: Page): Promise<{ selected: string; focused: boolean }> => page.evaluate(() => {
  const box = document.querySelector('#host-box');
  const field = box?.shadowRoot?.querySelector('input') ?? box?.querySelector('input') ?? null;
  const selected = field === null
    ? document.getSelection()?.toString() ?? ''
    : field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);

  return { selected,
    focused: box !== null && (box === document.activeElement || box.contains(document.activeElement)) };
});

test.describe('the selection of the page while a collaborative editor loads', () => {
  for (const place of ['field', 'text', 'shadow field', 'other editor'] as const) {
    test(`stays when the first sync makes the editor writable: ${place}`, async ({ context }) => {
      const doc = `room-${place.replace(' ', '-')}-${Math.random().toString(36).slice(2, 8)}`;
      const peer = await context.newPage();
      const page = await context.newPage();

      await gotoCollabPage(peer);
      await mountCollabEditor(peer, { doc,
        name: 'alpha',
        seedsEmptyRoom: true });
      await seedDocument(peer, 'alpha', [{ id: 'from-room',
        data: { text: 'from the room' } }]);

      await gotoCollabPage(page);
      await holdCollabDocFrames(page);
      const mounted = mountCollabEditor(page, { doc,
        name: 'beta',
        seedsEmptyRoom: false });
      const editor = page.getByTestId('beta').locator('[data-blok-editor]');

      await expect(editor).toHaveAttribute('data-blok-readonly', /.*/);
      await selectWords(page, place);
      const before = await readWords(page);

      expect(before.selected).toBe('plan');

      await releaseCollabDocFrames(page);
      await mounted;
      await expect(page.getByTestId('beta').getByText('from the room')).toBeVisible();
      await expect(editor).not.toHaveAttribute('data-blok-readonly', /.*/);

      expect(await readWords(page)).toEqual(before);
    });
  }
});
