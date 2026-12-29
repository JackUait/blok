import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';
import type { API, OutputBlockData } from '../../../../types';
import type { DatabasePermissionAction, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';
import { buildTool, destroyBuiltDatabases, fakeRow, makeDoc } from './tier3-harness';

let editor: Blok | undefined;
let holder: HTMLDivElement | undefined;

const quiet = async (): Promise<void> => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let frame = 0; frame < 3; frame++) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
  }
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
};

const table = (id: string, position: string): DatabaseViewConfig => ({
  id, name: 'Table', type: 'table', position, filters: [], sorts: [], visibleProperties: ['notes'],
});

const schema: PropertyDefinition[] = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
];

const doc = (views: number, locked = false): OutputBlockData[] => [
  { id: 'db', type: 'database', content: ['r1'], data: {
    title: 'Projects', emoji: '🌱', activeViewId: 'v1',
    schema: schema.map((property) => (locked && property.type === 'title' ? { ...property, databaseLocked: true } : property)),
    views: Array.from({ length: views }, (_, at) => table(`v${at + 1}`, `a${at}`)),
  } },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row', notes: 'n' }, position: 'a0' } },
];

const make = async (blocks: OutputBlockData[], readOnly: boolean): Promise<API> => {
  if (holder === undefined) throw new Error('missing editor holder');
  let ready: API | undefined;

  editor = new Blok({
    holder, readOnly, dataModel: 'hierarchical',
    tools: { paragraph: Paragraph, database: DatabaseTool, 'database-row': DatabaseRowTool },
    data: { blocks },
    onReady: (api) => { ready = api; },
  });
  await editor.isReady;
  await quiet();
  if (ready === undefined) throw new Error('editor did not expose its ready API');

  return ready;
};

/** A window of 650 px or less. */
const onPhone = (): void => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 650px)', media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
};

const setReadOnly = async (api: API, state: boolean): Promise<void> => {
  await api.readOnly.set(state);
  await quiet();
};

const root = (): HTMLElement => {
  const found = holder?.querySelector<HTMLElement>('[data-blok-element][data-blok-id="db"]');

  if (found === null || found === undefined) throw new Error('missing database');

  return found;
};

const titleMore = (): HTMLElement | null => root().querySelector<HTMLElement>('[data-blok-database-title-more]');

const titleRows = async (): Promise<string[]> => {
  titleMore()?.click();
  await quiet();

  return [...document.querySelectorAll('[data-blok-item-name^="database-title-"]')]
    .map((item) => item.getAttribute('data-blok-item-name') ?? '');
};

/** Every control a person sees in the database, and whether it can be used. */
const controls = (): string[] => [...root().querySelectorAll<HTMLElement>('button, [role="button"], [contenteditable]')]
  .filter((el) => el.closest('[hidden]') === null)
  .map((el) => [
    el.getAttribute('aria-label') ?? el.textContent ?? '',
    el.hasAttribute('disabled') ? 'disabled' : 'enabled',
    el.getAttribute('contenteditable') ?? '',
  ].join('|'))
  .sort();

/** jsdom has no DataTransfer, so a stand-in with its shape. */
const dragFileOver = (target: Element): boolean => {
  const event = new Event('dragover', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [new File(['x'], 'a.txt')], dropEffect: 'none' } });
  Object.defineProperty(event, 'clientX', { value: 0 });
  Object.defineProperty(event, 'clientY', { value: 0 });
  target.dispatchEvent(event);

  return root().querySelector('[data-blok-database-board-container][data-blok-drop-cue]') !== null;
};

const row = (): Element => {
  const found = root().querySelector('[data-blok-database-table-row][data-row-id="r1"]');

  if (found === null) throw new Error('missing row');

  return found;
};

describe('a database whose editor switches between reading and writing in place', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    history.replaceState(null, '', '/editor');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    destroyBuiltDatabases();
    holder?.remove();
    holder = undefined;
    PopoverRegistry.resetForTests();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    [1, ['copy-link', 'duplicate', 'view-database', 'edit', 'edit-icon', 'edit-layout', 'hide']],
    [2, ['view-database', 'edit', 'edit-icon', 'edit-layout', 'hide']],
  ])('opened for reading, then writing, with %i view(s): the title menu has every row', async (views, names) => {
    const api = await make(doc(views), true);

    await setReadOnly(api, false);

    expect(await titleRows()).toEqual(names.map((name) => `database-title-${name}`));
  });

  it.each([1, 2])('opened for reading, then writing, then reading, with %i view(s): the title menu closes, and only "View database" is left', async (views) => {
    const api = await make(doc(views), true);

    await setReadOnly(api, false);
    expect(await titleRows()).not.toEqual([]);
    await setReadOnly(api, true);

    expect(document.querySelector('[data-blok-popover-opened="true"]')).toBeNull();
    expect(await titleRows()).toEqual(['database-title-view-database']);
  });

  it('opened for reading, then writing: the same controls as opened for writing', async () => {
    await make(doc(2), false);
    const wanted = controls();

    editor?.destroy();
    holder?.replaceChildren();
    const api = await make(doc(2), true);

    await setReadOnly(api, false);

    expect(controls()).toEqual(wanted);
  });

  it('the icon before the title opens its picker only while writing', async () => {
    const api = await make(doc(1), true);
    const disabled = (): boolean | undefined => root().querySelector<HTMLButtonElement>('button[data-blok-database-icon]')?.disabled;

    await setReadOnly(api, false);
    expect(disabled()).toBe(false);
    await setReadOnly(api, true);
    expect(disabled()).toBe(true);
  });

  it('a file dragged over the rows is taken only while writing', async () => {
    const api = await make(doc(1), true);

    expect(dragFileOver(row())).toBe(false);
    await setReadOnly(api, false);
    expect(dragFileOver(row())).toBe(true);
    await setReadOnly(api, true);
    expect(dragFileOver(row())).toBe(false);
  });

  it('an open search keeps its focus when the host takes the right to change views', () => {
    const denied: DatabasePermissionAction[] = [];
    const { tool, el } = buildTool(
      makeDoc([fakeRow('a', 'db', { title: 'Alpha' }, 'a0')]),
      { permissions: { can: (action) => !denied.includes(action) } }
    );

    el.querySelector<HTMLElement>('[data-blok-testid="database-toolbar-search"]')?.click();
    const field = el.querySelector<HTMLInputElement>('[data-blok-testid="database-search-input"]');

    if (field === null) throw new Error('no search field');
    expect(field).toHaveFocus();
    denied.push('editStructure');
    tool.setReadOnly(false);

    expect(el.querySelector('[data-blok-database-title-more]')).toBeNull();
    expect(field).toHaveFocus();
  });

  it('a search ends when the page turns to reading: every row shows, and no field stays', async () => {
    const [database, first] = doc(1);
    const api = await make([
      { ...database, content: ['r1', 'r2'] },
      first,
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Other', notes: 'n' }, position: 'a1' } },
    ], false);
    const shown = (): Array<string | null> => [...root().querySelectorAll('[data-blok-database-table-row][data-row-id]')].map((el) => el.getAttribute('data-row-id'));

    root().querySelector<HTMLElement>('[data-blok-testid="database-toolbar-search"]')?.click();
    const field = root().querySelector<HTMLInputElement>('[data-blok-testid="database-search-input"]');

    if (field === null) throw new Error('no search field');
    field.value = 'Other';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await quiet();
    expect(shown()).toEqual(['r2']);
    await setReadOnly(api, true);

    expect(shown()).toEqual(['r1', 'r2']);
    await setReadOnly(api, false);

    expect(shown()).toEqual(['r1', 'r2']);
    expect(root().querySelector('[data-blok-testid="database-search-input"]')).toBeNull();
    expect(root().querySelector('[data-blok-database-search-clear]')).toBeNull();
    expect(root().querySelector<HTMLElement>('[data-blok-testid="database-toolbar-search"]')?.hidden).toBe(false);
  });

  // The toolbar's full page button is hidden up to 650 px, so the title menu is the only way there.
  describe('on a phone, for people who may not change views', () => {
    it.each([1, 2])('a reader, with %i view(s), gets the title menu with "View database" alone', async (views) => {
      onPhone();
      await make(doc(views), true);

      expect(await titleRows()).toEqual(['database-title-view-database']);
    });

    it.each([1, 2])('a locked database, with %i view(s), has the same menu', async (views) => {
      onPhone();
      await make(doc(views, true), false);

      expect(await titleRows()).toEqual(['database-title-view-database']);
    });

    it('the row opens the database, and the menu is gone while it is open', async () => {
      onPhone();
      await make(doc(1), true);
      await titleRows();

      document.querySelector<HTMLElement>('[data-blok-item-name="database-title-view-database"]')?.click();
      await quiet();

      expect(holder?.querySelector('[data-blok-database-full-open]')).not.toBeNull();
      expect(titleMore()?.style.display).toBe('none');

      history.back();
      await new Promise<void>((resolve) => { window.addEventListener('popstate', () => resolve(), { once: true }); });
      await quiet();

      expect(titleMore()?.style.display).toBe('');
    });

    it('a database that is a full page has none: there is nothing to open', async () => {
      onPhone();
      const [database, ...rows] = doc(1);

      await make([{ ...database, data: { ...database.data, fullPage: true } }, ...rows], true);

      expect(titleMore()).toBeNull();
    });

    it('the button and its focus stay when the page turns to writing, and the menu gets its other rows', async () => {
      onPhone();
      const api = await make(doc(2), true);
      const button = titleMore();

      if (button === null) throw new Error('no title menu');
      button.focus();
      await setReadOnly(api, false);

      expect(titleMore()).toBe(button);
      expect(button).toHaveFocus();
      expect(await titleRows()).toEqual(['view-database', 'edit', 'edit-icon', 'edit-layout', 'hide'].map((name) => `database-title-${name}`));
    });

  });

  // A reader has no toolbar, so its full page button is gone in a wide window as well.
  describe('in a wide window, for a reader', () => {
    it.each([1, 2])('with %i view(s) the title menu has "View database" alone', async (views) => {
      await make(doc(views), true);

      expect(await titleRows()).toEqual(['database-title-view-database']);
    });

    it('the row opens the database, and the menu is gone while it is open', async () => {
      await make(doc(1), true);
      await titleRows();
      document.querySelector<HTMLElement>('[data-blok-item-name="database-title-view-database"]')?.click();
      await quiet();

      expect(holder?.querySelector('[data-blok-database-full-open]')).not.toBeNull();
      expect(titleMore()?.style.display).toBe('none');
    });

    it('a database that is a full page has no title menu', async () => {
      const [database, ...rows] = doc(1);

      await make([{ ...database, data: { ...database.data, fullPage: true } }, ...rows], true);

      expect(titleMore()).toBeNull();
    });

    it('a locked database has none: its toolbar still has the full page button', async () => {
      await make(doc(2, true), false);

      expect(titleMore()).toBeNull();
    });
  });
});
