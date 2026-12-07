/**
 * A press in a cell that never gets its pointerup (a macOS Ctrl+click opens a
 * context menu; the window loses focus mid-press) must still end the press.
 * Until it ends, Blok skips every Yjs write, so typing never reaches undo,
 * peers or the server.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAPTURE, boot, buildDoc, cellAt, h, setup, sleep, teardown, typeInto } from './undo-harness';
import type { TestEditor } from './undo-harness';

const gridWithParagraphBelow = (): ReturnType<typeof buildDoc> => {
  const doc = buildDoc([[{ blocks: ['a'] }, { blocks: ['b'] }]], { a: 'A', b: 'B' });

  doc.blocks.push({ id: 'after', type: 'paragraph', data: { text: 'after' } });

  return doc;
};

const press = (target: HTMLElement, init: PointerEventInit = {}): void => {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...init }));
};

const clickBody = (): void => {
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
};

const isDragActive = (editor: TestEditor): boolean =>
  (editor.blocks as unknown as { isPointerDragActive: boolean }).isPointerDragActive;

const paragraphText = (): string | null | undefined =>
  h.holder.querySelector('[data-blok-id="after"]')?.textContent;

describe('a press in a table cell that never gets a pointerup', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('a Ctrl+click that opens the context menu ends the press, so typing reaches Yjs and undo', async () => {
    const editor = await boot(gridWithParagraphBelow());
    const cell = cellAt(0, 0);

    press(cell, { ctrlKey: true });
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    await sleep(CAPTURE);
    await typeInto('after', 'typed');
    await sleep(CAPTURE);
    clickBody();
    await sleep(CAPTURE);
    const yjsText = editor.module.yjsManager.getBlockDataObject('after')?.text;

    editor.history.undo();
    await sleep(100);

    expect({ yjsText, dom: paragraphText() }).toEqual({ yjsText: 'typed', dom: 'after' });
  }, 30_000);

  it('the window losing focus mid-press ends the press, so typing reaches Yjs', async () => {
    const editor = await boot(gridWithParagraphBelow());

    press(cellAt(0, 0));
    window.dispatchEvent(new Event('blur'));
    await sleep(CAPTURE);

    expect(isDragActive(editor)).toBe(false);

    await typeInto('after', 'typed');
    await sleep(CAPTURE);

    expect(editor.module.yjsManager.getBlockDataObject('after')?.text).toBe('typed');
  }, 30_000);

  it('after a Ctrl+click, moving the mouse with no button held draws no cell box', async () => {
    await boot(gridWithParagraphBelow());
    const cell = cellAt(0, 0);
    const other = cellAt(0, 1);

    press(cell, { ctrlKey: true });
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => other });
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 0, clientX: 5, clientY: 5 }));
    Reflect.deleteProperty(document, 'elementFromPoint');
    await sleep(20);

    expect(h.holder.querySelectorAll('[data-blok-table-cell-selected]').length).toBeLessThanOrEqual(1);
  }, 30_000);
});
