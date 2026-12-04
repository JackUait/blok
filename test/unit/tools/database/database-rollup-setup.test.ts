import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { IconChevronDown20 } from '../../../../src/components/icons';
import { PopoverItemType } from '../../../../src/components/utils/popover/components/popover-item';
import { openRollupSetup, rollupSetupItems } from '../../../../src/tools/database/database-rollup-setup';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import type { RollupSetupHost } from '../../../../src/tools/database/database-rollup-setup';
import type { PopoverItemDefaultParams, PopoverItemHtmlParams, PopoverItemParams } from '../../../../types/utils/popover/popover-item';
import type { DatabaseData, PropertyDefinition } from '../../../../src/tools/database/types';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';

const relation: PropertyDefinition = { id: 'rel', name: 'Related', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'other' } };
const rollup: PropertyDefinition = {
  id: 'ru', name: 'Rollup', type: 'rollup', position: 'a2',
  rollup: { relationPropertyId: 'rel', targetPropertyId: 'n', function: 'show_original' },
};
const targets: PropertyDefinition[] = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'n', name: 'Number', type: 'number', position: 'a1', number: { format: 'percent' } },
  { id: 'c', name: 'Done', type: 'checkbox', position: 'a2' },
  { id: 'r2', name: 'Other rollup', type: 'rollup', position: 'a3' },
];

const makeHost = (overrides: Partial<RollupSetupHost> = {}): RollupSetupHost => ({
  i18n: { t: (key: string) => key },
  schema: () => [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }, relation, rollup],
  targetSchema: (databaseId) => (databaseId === 'other' ? targets : []),
  update: vi.fn(),
  ...overrides,
});

const isDefault = (item: PopoverItemParams): item is PopoverItemDefaultParams =>
  item.type === undefined || item.type === PopoverItemType.Default;

const rows = (items: PopoverItemParams[]): PopoverItemDefaultParams[] => items.filter(isDefault);

const childrenOf = (item: PopoverItemDefaultParams | undefined): PopoverItemDefaultParams[] => {
  const children: PopoverItemParams[] = item !== undefined && 'children' in item ? item.children?.items ?? [] : [];

  return rows(children);
};

const flatLeaves = (items: PopoverItemDefaultParams[]): PopoverItemDefaultParams[] =>
  items.flatMap((item) => ('children' in item && item.children !== undefined ? flatLeaves(childrenOf(item)) : [item]));

describe('rollup setup menu (notion-spec-2 §20.11, §18.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens at its table width, whatever its rows measure', () => {
    const cell = document.createElement('div');

    document.body.appendChild(cell);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 600, height: 20 }));
    const popover = openRollupSetup(cell, rollup, makeHost());

    expect(popover.getElement().style.getPropertyValue('--width')).toBe(menuWidthPx('database-rollup-setup', 'en'));
    popover.destroy();
    cell.remove();
  });

  it('shows Relation, Property and Calculate as labelled dropdowns, in that order', () => {
    const items = rollupSetupItems(rollup, makeHost());
    const labels = items
      .filter((item): item is PopoverItemHtmlParams => item.type === PopoverItemType.Html)
      .map((item) => item.element.textContent);

    expect(labels).toEqual(['tools.database.rollupRelation', 'tools.database.rollupProperty', 'tools.database.rollupFunction']);
    expect(rows(items).map((row) => row.title)).toEqual(['Related', 'Number', 'tools.database.rollupFn.show_original']);
    expect(items.filter((item) => item.type === PopoverItemType.Separator)).toHaveLength(2);
  });

  it('draws a down chevron on each dropdown, and the type icon on Relation and Property only', () => {
    const [rel, prop, calc] = rows(rollupSetupItems(rollup, makeHost()));

    for (const row of [rel, prop, calc]) {
      expect(row.trailingIcon).toBe(IconChevronDown20);
      expect('children' in row ? row.children?.hideChevron : undefined).toBe(true);
    }
    expect(rel.icon).toBeDefined();
    expect(prop.icon).toBeDefined();
    expect(calc.icon).toBeUndefined();
  });

  it('picking a relation writes it', () => {
    const host = makeHost();
    const [rel] = rows(rollupSetupItems(rollup, host));

    childrenOf(rel).find((item) => item.title === 'Related')?.onActivate?.(rel);

    expect(host.update).toHaveBeenCalledWith({ rollup: expect.objectContaining({ relationPropertyId: 'rel' }) });
  });

  it('picking a relation on an unset rollup fills Property with the related title (§18.3)', () => {
    const host = makeHost();
    const bare: PropertyDefinition = { id: 'ru', name: 'Rollup', type: 'rollup', position: 'a2' };
    const [rel] = rows(rollupSetupItems(bare, host));

    childrenOf(rel).find((item) => item.title === 'Related')?.onActivate?.(rel);

    expect(host.update).toHaveBeenCalledTimes(1);
    expect(host.update).toHaveBeenCalledWith({ rollup: { relationPropertyId: 'rel', targetPropertyId: 't', function: 'show_original' } });
  });

  it('never offers a rollup as the property, and a picked Number brings its format', () => {
    const host = makeHost();
    const unformatted: PropertyDefinition = { ...rollup, rollup: { relationPropertyId: 'rel', targetPropertyId: 't', function: 'show_original' } };
    const [, prop] = rows(rollupSetupItems(unformatted, host));
    const offered = childrenOf(prop);

    expect(offered.map((item) => item.title)).toEqual(['Name', 'Number', 'Done']);
    offered.find((item) => item.title === 'Number')?.onActivate?.(prop);

    expect(host.update).toHaveBeenCalledWith({
      rollup: expect.objectContaining({ targetPropertyId: 'n' }),
      number: { format: 'percent' },
    });
  });

  it('offers the calculations of the picked property, and a new one drops Show as', () => {
    const host = makeHost();
    const shown: PropertyDefinition = { ...rollup, rollup: { relationPropertyId: 'rel', targetPropertyId: 'c', function: 'show_original' }, number: { showAs: 'bar' } };
    const [, , calc] = rows(rollupSetupItems(shown, host));
    const leaves = flatLeaves(childrenOf(calc));

    expect(leaves.map((item) => item.name)).toEqual([
      'rollupFunction-show_original', 'rollupFunction-count', 'rollupFunction-checked', 'rollupFunction-unchecked',
      'rollupFunction-percent_checked', 'rollupFunction-percent_unchecked',
    ]);
    leaves.find((item) => item.name === 'rollupFunction-checked')?.onActivate?.(calc);

    expect(host.update).toHaveBeenCalledWith({ rollup: expect.objectContaining({ function: 'checked' }), number: {} });
  });

  it('asks for a relation and a property while none is picked (§18.3)', () => {
    const bare: PropertyDefinition = { id: 'ru', name: 'Rollup', type: 'rollup', position: 'a2' };
    const [rel, prop] = rows(rollupSetupItems(bare, makeHost()));

    expect(rel.title).toBe('tools.database.rollupSelectRelation');
    expect(prop.title).toBe('tools.database.rollupSelectProperty');
  });

  it('marks the current calculation', () => {
    const [, , calc] = rows(rollupSetupItems(rollup, makeHost()));
    const current = flatLeaves(childrenOf(calc)).filter((item) => item.isActive === true);

    expect(current.map((item) => item.name)).toEqual(['rollupFunction-show_original']);
  });
});

describe('DatabaseTool.openRollupSetup', () => {
  const schema: PropertyDefinition[] = [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    { id: 'n', name: 'Number', type: 'number', position: 'a1' },
    { id: 'rel', name: 'Related', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db' } },
    { id: 'ru', name: 'Rollup', type: 'rollup', position: 'a3', rollup: { relationPropertyId: 'rel', targetPropertyId: 'n', function: 'show_original' } },
  ];
  const data = (): DatabaseData => ({
    schema: structuredClone(schema),
    views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n', 'rel', 'ru'] }],
    activeViewId: 'v',
  });
  const menu = (): HTMLElement | null => document.querySelector('[data-blok-popover-custom-class~="blok-database-rollup-setup"]');
  const relationRow = (): Element | null => menu()?.querySelector('[data-blok-item-name="rollupSetupRelation"]') ?? null;

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('opens the menu with its three sections for a rollup', () => {
    const doc = makeDoc([{ id: 'db', name: 'database', parentId: null, data: {} }, rowSeed('r1', 'db', { properties: { title: 'One' } })]);
    const { tool, el } = buildDatabase(doc, 'db', data());
    const cell = el.querySelector<HTMLElement>('[data-row-id="r1"] [data-property-id="ru"]');

    if (cell === null) throw new Error('no rollup cell');
    tool.openRollupSetup({ cell, propertyId: 'ru' });
    const rows = [...(menu()?.querySelectorAll<HTMLElement>('[data-blok-database-rollup-setup-label]') ?? [])].map((node) => node.textContent);

    expect(rows).toEqual(['tools.database.rollupRelation', 'tools.database.rollupProperty', 'tools.database.rollupFunction']);
  });

  const filledDoc = (): ReturnType<typeof makeDoc> => makeDoc([
    { id: 'db', name: 'database', parentId: null, data: {} },
    rowSeed('r1', 'db', { properties: { title: 'One', rel: [{ id: 'r2' }] } }),
    rowSeed('r2', 'db', { properties: { title: 'Two', n: 7 } }),
  ]);
  const rollupCell = (el: HTMLElement): HTMLElement => {
    const cell = el.querySelector<HTMLElement>('[data-row-id="r1"] [role="gridcell"][data-property-id="ru"]');

    if (cell === null) throw new Error('no rollup cell');

    return cell;
  };

  it('the table\'s Configure rollup button opens the menu over the cell (§20.11)', () => {
    const { el } = buildDatabase(filledDoc(), 'db', data());
    const cell = rollupCell(el);
    const configure = cell.querySelector<HTMLButtonElement>('[data-blok-database-table-cell-action="configure"]');

    expect(configure).not.toBeNull();
    configure?.click();

    expect(relationRow()).not.toBeNull();
  });

  it('a plain click on a configured rollup cell opens the menu (§20.11)', () => {
    const { el } = buildDatabase(filledDoc(), 'db', data());

    rollupCell(el).click();

    expect(relationRow()).not.toBeNull();
  });

  it('a plain click on an unconfigured rollup cell opens the menu 6px in from the cell (§18.3)', () => {
    const bare = data();

    bare.schema[3] = { id: 'ru', name: 'Rollup', type: 'rollup', position: 'a3' };
    const { el } = buildDatabase(filledDoc(), 'db', bare);
    const cell = rollupCell(el);

    vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 300, y: 200, width: 200, height: 37 }));
    cell.click();
    const popover = menu();

    expect(relationRow()).not.toBeNull();
    expect(popover?.style.left).toBe('306px');
  });

  it('a shift-click on a rollup cell opens no menu', () => {
    const { el } = buildDatabase(filledDoc(), 'db', data());

    rollupCell(el).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));

    expect(menu()).toBeNull();
  });

  it('has no Configure rollup button while the database is locked', () => {
    const locked = data();

    locked.schema[0] = { ...locked.schema[0], databaseLocked: true };
    const { el } = buildDatabase(filledDoc(), 'db', locked);

    expect(rollupCell(el).querySelector('[data-blok-database-table-cell-action="configure"]')).toBeNull();
  });

  it('opens nothing for a property that is not a rollup', () => {
    const doc = makeDoc([{ id: 'db', name: 'database', parentId: null, data: {} }, rowSeed('r1', 'db', { properties: { title: 'One' } })]);
    const { tool, el } = buildDatabase(doc, 'db', data());
    const cell = el.querySelector<HTMLElement>('[data-row-id="r1"] [data-property-id="n"]');

    if (cell === null) throw new Error('no number cell');
    tool.openRollupSetup({ cell, propertyId: 'n' });

    expect(menu()).toBeNull();
  });
});
