/** The date and person editors are downloaded apart, and neither the click that asks for one nor the keys after it are lost. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as LateEditors from '../../../../../src/tools/database/cells/late-editors';
import type { CellEditorContext, CellEditorHandle } from '../../../../../src/tools/database/cells/types';
import type { PropertyType, PropertyValue } from '../../../../../src/tools/database/types';
import { editorRoot, makeAnchor, makeEditorContext, makeProperty, press, pressOutside } from './helpers';

const EDITORS = '../../../../../src/tools/database/cells/late-editors';
const people = [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }];
/** `arrive` ends the download. It is null until one waits for it. */
const download: { arrive: (() => void) | null; failures: number; count: number } = { arrive: null, failures: 0, count: 0 };

const later = async <T>(original: () => Promise<T>): Promise<T> => {
  download.count += 1;
  if (download.failures > 0) {
    download.failures -= 1;
    throw new Error('offline');
  }
  const code = await original();

  await new Promise<void>((resolve) => {
    download.arrive = resolve;
  });

  return code;
};

const settle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 20);
});

const arrive = async (): Promise<void> => {
  await vi.waitFor(() => expect(download.arrive).not.toBeNull());
  await settle();
  download.arrive?.();
  await vi.dynamicImportSettled();
  await settle();
};

const open = async (type: PropertyType, value: PropertyValue | undefined, ctx: CellEditorContext, anchor: HTMLElement): Promise<CellEditorHandle> => {
  const { openCellEditor } = await import('../../../../../src/tools/database/cells');

  return openCellEditor(makeProperty(type), value, anchor, ctx);
};

const waitingField = (): HTMLInputElement => {
  const field = document.activeElement;

  if (!(field instanceof HTMLInputElement)) throw new Error('no field has the focus');

  return field;
};

const type = (text: string): void => {
  const field = waitingField();

  field.value += text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.assign(download, { arrive: null, failures: 0, count: 0 });
  vi.doMock(EDITORS, (original) => later(() => original<typeof LateEditors>()));
});

afterEach(() => {
  vi.doUnmock(EDITORS);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('a cell editor that is still downloading', () => {
  it('counts as open, and opens in the clicked cell when it arrives', async () => {
    const anchor = makeAnchor();
    const openEditors = new Map<CellEditorHandle, HTMLElement>();
    const handle = await open('date', '2026-12-20', makeEditorContext({ openEditors }), anchor);

    expect(handle.isOpen).toBe(true);
    expect(openEditors.has(handle)).toBe(true);
    expect(editorRoot()).toBeNull();

    await arrive();

    expect(editorRoot()?.hasAttribute('data-blok-database-date-editor')).toBe(true);
    expect(handle.isOpen).toBe(true);

    handle.close();

    expect(handle.isOpen).toBe(false);
  });

  it('gives the editor the text and the keys pressed meanwhile, in order', async () => {
    const onCommit = vi.fn();

    await open('person', [], makeEditorContext({ people, onCommit }), makeAnchor());
    type('bo');
    press(waitingField(), 'Enter');
    type('ad');
    press(waitingField(), 'Enter');

    expect(onCommit).not.toHaveBeenCalled();

    await arrive();

    expect(onCommit.mock.calls.map(([value]: unknown[]) => value)).toEqual([[{ id: 'bob' }], [{ id: 'bob' }, { id: 'ada' }]]);
  });

  it('replaces the date with the date typed meanwhile', async () => {
    const onCommit = vi.fn();

    await open('date', '2026-12-20', makeEditorContext({ onCommit }), makeAnchor());
    type('12/24/2026');
    press(waitingField(), 'Enter');
    await arrive();

    expect(onCommit).toHaveBeenCalledWith('2026-12-24');
  });

  it('keeps the keys from the page behind it', async () => {
    const onKey = vi.fn();

    document.addEventListener('keydown', onKey);
    await open('person', [], makeEditorContext({ people }), makeAnchor());
    press(waitingField(), 'Backspace');
    document.removeEventListener('keydown', onKey);

    expect(onKey).not.toHaveBeenCalled();
  });

  it.each([
    ['a press outside', pressOutside],
    ['Escape', (): void => void press(waitingField(), 'Escape')],
  ])('opens nothing after %s, and closes once', async (_name, leave) => {
    const onClose = vi.fn();
    const handle = await open('person', [], makeEditorContext({ people, onClose }), makeAnchor());

    leave();

    expect(handle.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    await arrive();

    expect(editorRoot()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('input')).toHaveLength(0);
  });

  it('opens nothing when the focus moved on', async () => {
    const elsewhere = document.createElement('input');
    const onClose = vi.fn();

    document.body.appendChild(elsewhere);
    await open('date', null, makeEditorContext({ onClose }), makeAnchor());
    elsewhere.focus();
    await arrive();

    expect(editorRoot()).toBeNull();
    expect(elsewhere).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('still opens after a second press on the same cell', async () => {
    const anchor = makeAnchor();

    await open('date', null, makeEditorContext(), anchor);
    anchor.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    anchor.focus();
    await arrive();

    expect(editorRoot()).not.toBeNull();
  });

  it('opens nothing when the cell is gone', async () => {
    const anchor = makeAnchor();
    const onClose = vi.fn();

    await open('date', null, makeEditorContext({ onClose }), anchor);
    anchor.remove();
    await arrive();

    expect(editorRoot()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes after a failed download, and the next click tries again', async () => {
    const onClose = vi.fn();

    download.failures = 1;
    const handle = await open('date', null, makeEditorContext({ onClose }), makeAnchor());

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(handle.isOpen).toBe(false);

    await open('date', null, makeEditorContext(), makeAnchor());
    await arrive();

    expect(download.count).toBe(2);
    expect(editorRoot()).not.toBeNull();
  });

  it('opens at once when the code is there', async () => {
    const { lateEditors } = await import('../../../../../src/tools/database/cells/lazy-editors');
    const loading = lateEditors.load();

    await arrive();
    await loading;
    await open('date', null, makeEditorContext(), makeAnchor());

    expect(editorRoot()).not.toBeNull();
  });

  it('downloads nothing for a person cell without a people list', async () => {
    const onClose = vi.fn();
    const handle = await open('person', [], makeEditorContext({ onClose }), makeAnchor());

    await settle();

    expect(handle.isOpen).toBe(false);
    expect(download.count).toBe(0);
  });
});

describe('the early download', () => {
  it('asks once, and only for a column that needs them', async () => {
    const { warmCellEditors } = await import('../../../../../src/tools/database/cells/lazy-editors');

    warmCellEditors(['title', 'text']);
    await settle();
    expect(download.count).toBe(0);

    warmCellEditors(['title', 'date']);
    warmCellEditors(['title', 'date']);
    await vi.waitFor(() => expect(download.count).toBe(1));
    await settle();
    expect(download.count).toBe(1);
  });
});
