// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDocumentAgentSession } from '../../../src/shared/agent';
import { BlockStore } from '../../../src/shared/agent/block-store';
import { DocSnapshot } from '../../../src/shared/agent/snapshot';
import { createHeadlessAgentSetup, loadStoredDocument } from '../../../src/view/agent-runtime';

import type { OutputData } from '../../../types';
import type { AgentCommand, AgentSession } from '../../../types/agent';

/**
 * A command in a batch looks at what it changes, never at every block: a batch of N commands over M blocks
 * would cost N times M. The law counts the blocks looked at, so it reads the same on any machine.
 */
const FEW = 3;
const MANY = 30;
const SMALL = 50;
const LARGE = 450;

type Seeded = OutputData['blocks'][number] & { id: string };

const text = (id: string, parent?: string): Seeded =>
  ({ id, type: 'paragraph', ...(parent !== undefined && { parent }), data: { text: [{ text: `Text of ${id}` }] } });
const each = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

const table = (id: string, rows: number, cols: number): Seeded[] => {
  const cells = each(rows, row => each(cols, col => `${id}-${row}-${col}`));

  return [
    {
      id, type: 'table', content: cells.flat(),
      data: { withHeadings: false, withHeadingColumn: false, content: cells.map((ids, row) => ids.map((cell, col) => ({ id: `${id}c${col}`, rowId: `${id}r${row}`, blocks: [cell] }))) },
    },
    ...cells.flat().map(cell => text(cell, id)),
  ];
};

const position = (index: number): string => `a${String(index).padStart(4, '0')}x`;

/** What makes a command read more rows: a parent and sub-item pair, or a manual row order kept by the open view. */
type RowsWith = 'subItems' | 'ownOrder';

const relation = (id: string, role: string, target: string): Record<string, unknown> =>
  ({ id, name: id, type: 'relation', position: `c${id}`, relation: { targetDatabaseId: target, role } });

const database = (id: string, rows: number, rowsWith?: RowsWith): Seeded[] => [
  {
    id, type: 'database', content: each(rows, index => `${id}-r${index}`),
    data: {
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'num', name: 'Num', type: 'number', position: 'a1' },
        { id: 'st', name: 'State', type: 'select', position: 'a2', config: { options: each(MANY + 5, index => ({ id: `o${index}`, label: `O${index}`, position: position(index) })) } },
        ...each(MANY + 5, index => ({ id: `x${index}`, name: `X${index}`, type: 'text', position: `b${position(index)}` })),
        ...(rowsWith === 'subItems' ? [relation('up', 'parentItem', id), relation('down', 'subItems', id)] : []),
      ],
      views: each(MANY + 5, index => ({ id: `v${index}`, name: `V${index}`, type: 'table', position: position(index), sorts: [], filters: [], visibleProperties: [], ...(rowsWith === 'ownOrder' && index === 0 && { rowOrder: { [`${id}-r1`]: position(0) } }) })),
      activeViewId: 'v0',
    },
  },
  ...each(rows, (index): Seeded => ({ id: `${id}-r${index}`, type: 'database-row', parent: id, content: [], data: { properties: { name: `Row ${index}`, num: index }, position: position(index) } })),
];

const seed = (extra: number, rows = MANY + 5, tableRows = MANY + 5, rowsWith?: RowsWith): OutputData => ({ blocks: [
  ...each(MANY + 5, index => text(`p${index}`)),
  ...each(MANY + 5, (index): Seeded[] => [
    { id: `cl${index}`, type: 'column_list', content: each(3, col => `cl${index}-${col}`), data: {} },
    ...each(3, (col): Seeded[] => [{ id: `cl${index}-${col}`, type: 'column', parent: `cl${index}`, content: [`cl${index}-${col}p`], data: {} }, text(`cl${index}-${col}p`, `cl${index}-${col}`)]).flat(),
  ]).flat(),
  { id: 'T', type: 'tabs', content: each(MANY + 5, index => `t${index}`), data: {} },
  ...each(MANY + 5, (index): Seeded[] => [{ id: `t${index}`, type: 'tab', parent: 'T', content: [`t${index}p`], data: { title: `Tab ${index}` } }, text(`t${index}p`, `t${index}`)]).flat(),
  { id: 'im', type: 'image', data: { url: 'https://example.com/a.png', naturalWidth: 1000, naturalHeight: 800 } },
  ...['audio', 'video', 'file', 'embed'].map((type): Seeded => ({ id: type, type, data: type === 'embed' ? {} : { url: `https://example.com/a.${type}` } })),
  ...table('tb', tableRows, 4),
  ...database('db', rows, rowsWith),
  ...database('db2', 1),
  ...each(extra, index => text(`e${index}`)),
] as OutputData['blocks'] });

const RANGE = { fromRow: 1, fromCol: 1, toRow: 2, toCol: 2 };
const pen = { type: 'line', color: '#ff0000', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5, size: 0.01 };
const url = 'https://example.com/b';
const row = (index: number): string => `db-r${index}`;
const db = (name: string, args: Record<string, unknown> = {}): AgentCommand => ({ name: `database.${name}`, args: { id: 'db', ...args } });
const tb = (name: string, args: Record<string, unknown>): AgentCommand => ({ name: `table.${name}`, args: { id: 'tb', ...args } });

/** Made by a batch of their own first, for the commands that take the id of one. */
const MADE: Record<string, (index: number) => AgentCommand> = {
  template: () => db('addTemplate'),
  comment: i => db('addComment', { rowId: row(i), text: 'Hi' }),
};

/** What the nth of many equal commands in one batch is. A list: the command after what it needs. `made`: the nth id of `MADE`. */
const COMMANDS: Record<string, (index: number, made: string) => AgentCommand | AgentCommand[]> = {
  'audio.setCover': () => ({ name: 'audio.setCover', args: { id: 'audio', url } }),
  'audio.setSource': () => ({ name: 'audio.setSource', args: { id: 'audio', url } }),
  'block.convert': i => ({ name: 'block.convert', args: { id: `p${i}`, type: 'quote' } }),
  'block.delete': i => ({ name: 'block.delete', args: { id: `p${i}` } }),
  'block.duplicate': i => ({ name: 'block.duplicate', args: { id: `p${i}` } }),
  'block.insert': i => ({ name: 'block.insert', args: { type: 'paragraph', data: { text: 'New' } }, ref: `n${i}` }),
  'block.move': i => ({ name: 'block.move', args: { id: `p${i}`, position: { after: 'p33' } } }),
  'block.update': i => ({ name: 'block.update', args: { id: `p${i}`, data: { text: 'New' } } }),
  'bookmark.create': () => ({ name: 'bookmark.create', args: { url } }),
  'column_list.addColumn': i => ({ name: 'column_list.addColumn', args: { id: `cl${i}`, at: 1 } }),
  'column_list.create': () => ({ name: 'column_list.create', args: { count: 2 } }),
  'column_list.removeColumn': i => ({ name: 'column_list.removeColumn', args: { id: `cl${i}`, index: 0 } }),
  'column_list.setWidths': i => ({ name: 'column_list.setWidths', args: { id: `cl${i}`, ratios: [1, 2, 1] } }),
  'database.addComment': i => db('addComment', { rowId: row(i), text: 'Hi' }),
  'database.addOption': i => db('addOption', { propertyId: 'st', label: `New ${i}` }),
  'database.addProperty': i => db('addProperty', { name: `P${i}`, type: 'text' }),
  'database.addRow': () => db('addRow', { values: { name: 'New' } }),
  'database.addTemplate': () => db('addTemplate'),
  'database.addView': () => db('addView', { type: 'list' }),
  'database.applyTemplate': (i, made) => db('applyTemplate', { rowId: row(i), templateId: made }),
  'database.changePropertyType': i => db('changePropertyType', { propertyId: `x${i}`, type: 'number' }),
  'database.create': () => ({ name: 'database.create', args: { title: 'New' } }),
  'database.deleteComment': (_, made) => db('deleteComment', { commentId: made }),
  'database.deleteOption': i => db('deleteOption', { propertyId: 'st', optionId: `o${i}`, rows: 'delete' }),
  'database.deleteProperty': i => db('deleteProperty', { propertyId: `x${i}` }),
  'database.deletePropertyPermanently': i => [db('deleteProperty', { propertyId: `x${i}` }), db('deletePropertyPermanently', { propertyId: `x${i}` })],
  'database.deleteRow': i => db('deleteRow', { rowId: row(i) }),
  'database.deleteView': i => db('deleteView', { viewId: `v${i}` }),
  'database.duplicateProperty': i => db('duplicateProperty', { propertyId: `x${i}` }),
  'database.duplicateRow': i => db('duplicateRow', { rowId: row(i) }),
  'database.duplicateView': i => db('duplicateView', { viewId: `v${i}` }),
  'database.editComment': (_, made) => db('editComment', { commentId: made, text: 'Ho' }),
  'database.moveOption': i => db('moveOption', { propertyId: 'st', optionId: `o${i + 1}`, before: 'o0' }),
  'database.moveRow': i => db('moveRow', { rowId: row(i + 1), before: row(0) }),
  'database.moveRowTo': i => db('moveRowTo', { rowId: row(i), databaseId: 'db2' }),
  'database.moveView': i => db('moveView', { viewId: `v${i + 1}`, before: 'v0' }),
  'database.recolorOption': i => db('recolorOption', { propertyId: 'st', optionId: `o${i}`, color: 'red' }),
  'database.renameOption': i => db('renameOption', { propertyId: 'st', optionId: `o${i}`, label: `New ${i}` }),
  'database.renameView': i => db('renameView', { viewId: `v${i}`, name: 'New' }),
  'database.replyToComment': (_, made) => db('replyToComment', { threadId: made, text: 'Ho' }),
  'database.resolveComment': (_, made) => db('resolveComment', { threadId: made }),
  'database.restoreProperty': i => [db('deleteProperty', { propertyId: `x${i}` }), db('restoreProperty', { propertyId: `x${i}` })],
  'database.setDefaultTemplate': () => db('setDefaultTemplate', { templateId: null }),
  'database.setLayout': i => db('setLayout', { viewId: `v${i}`, type: 'gallery' }),
  'database.setLock': () => db('setLock', { locked: true }),
  'database.setRowValues': i => db('setRowValues', { rowId: row(i), values: { num: 5 } }),
  'database.setTemplateRepeat': (_, made) => db('setTemplateRepeat', { templateId: made, repeat: null }),
  'database.updateProperty': i => db('updateProperty', { propertyId: `x${i}`, name: `New ${i}` }),
  'database.updateView': i => db('updateView', { viewId: `v${i}`, changes: { sorts: [{ propertyId: 'num', direction: 'asc' }] } }),
  'doc.setCover': () => ({ name: 'doc.setCover', args: { cover: null } }),
  'doc.setIcon': () => ({ name: 'doc.setIcon', args: { icon: { type: 'emoji', value: 'A' } } }),
  'doc.setTitle': i => ({ name: 'doc.setTitle', args: { title: `New ${i}` } }),
  'embed.create': () => ({ name: 'embed.create', args: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } }),
  'embed.setUrl': () => ({ name: 'embed.setUrl', args: { id: 'embed', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } }),
  'file.setSource': () => ({ name: 'file.setSource', args: { id: 'file', url } }),
  'image.addMarkup': () => ({ name: 'image.addMarkup', args: { id: 'im', items: [pen] } }),
  'image.crop': () => ({ name: 'image.crop', args: { id: 'im', rect: { x: 10, y: 10, w: 50, h: 50 } } }),
  'image.flip': () => ({ name: 'image.flip', args: { id: 'im' } }),
  'image.removeMarkup': () => [{ name: 'image.addMarkup', args: { id: 'im', items: [pen] } }, { name: 'image.removeMarkup', args: { id: 'im', all: true } }],
  'image.rotate': () => ({ name: 'image.rotate', args: { id: 'im', turns: 1 } }),
  'image.setSource': () => ({ name: 'image.setSource', args: { id: 'im', url } }),
  'image.straighten': i => ({ name: 'image.straighten', args: { id: 'im', degrees: 1 + i % 5 } }),
  'markdown.insert': () => ({ name: 'markdown.insert', args: { markdown: 'One **bold** line' } }),
  'table.clearCells': () => tb('clearCells', { range: RANGE }),
  'table.create': () => ({ name: 'table.create', args: { rows: 2, cols: 2 } }),
  'table.deleteColumns': () => [tb('insertColumns', { at: 1, count: 1 }), tb('deleteColumns', { at: 1 })],
  'table.deleteRows': () => tb('deleteRows', { at: 1 }),
  'table.duplicateColumns': () => [tb('duplicateColumns', { at: 1 }), tb('deleteColumns', { at: 1 })],
  'table.duplicateRows': () => tb('duplicateRows', { at: 1 }),
  'table.fillCells': () => tb('fillCells', { range: RANGE, direction: 'down' }),
  'table.insertColumns': () => [tb('insertColumns', { at: 1, count: 1 }), tb('deleteColumns', { at: 1 })],
  'table.insertRows': () => tb('insertRows', { at: 1, count: 1 }),
  'table.mergeCells': () => [tb('mergeCells', { range: RANGE }), tb('splitCell', { row: 1, col: 1 })],
  'table.moveColumn': () => tb('moveColumn', { from: 1, to: 2 }),
  'table.moveRow': () => tb('moveRow', { from: 1, to: 2 }),
  'table.splitCell': () => [tb('mergeCells', { range: RANGE }), tb('splitCell', { row: 1, col: 1 })],
  'table.styleCells': i => tb('styleCells', { range: RANGE, color: i % 2 === 0 ? 'red' : 'blue' }),
  'tabs.addTab': i => ({ name: 'tabs.addTab', args: { id: 'T', title: `New ${i}` } }),
  'tabs.create': () => ({ name: 'tabs.create', args: {} }),
  'tabs.deleteTab': i => ({ name: 'tabs.deleteTab', args: { id: 'T', tabId: `t${i}` } }),
  'text.delete': i => ({ name: 'text.delete', args: { id: `p${i}`, range: { start: 0, end: 2 } } }),
  'text.format': i => ({ name: 'text.format', args: { id: `p${i}`, range: 'all', set: { bold: true } } }),
  'text.insert': i => ({ name: 'text.insert', args: { id: `p${i}`, at: 0, text: 'New' } }),
  'text.replace': i => ({ name: 'text.replace', args: { id: `p${i}`, with: 'New' } }),
  'video.setSource': () => ({ name: 'video.setSource', args: { id: 'video', url } }),
};

/** Asked for one at a time, or the whole document is what it asks for. */
const NOT_BATCHED = ['doc.find', 'doc.read', 'history.redo', 'history.undo', 'image.updateMarkup', 'markdown.export'];

const NEEDS: Record<string, string> = {
  'database.applyTemplate': 'template', 'database.setTemplateRepeat': 'template',
  'database.deleteComment': 'comment', 'database.editComment': 'comment',
  'database.replyToComment': 'comment', 'database.resolveComment': 'comment',
};

/** These read every row of their database, because each row may hold a value they change. */
const READS_ROWS = [
  'database.changePropertyType', 'database.deleteOption', 'database.deletePropertyPermanently', 'database.duplicateProperty',
];

/**
 * Rows each command reads per row of the database, as it is today: these may only get lower.
 * The rest of the commands read no more with sub-items or a view's own order than without.
 */
const READS_ROWS_WITH: Record<RowsWith, Record<string, number>> = {
  subItems: { 'database.deleteRow': 3, 'database.duplicateRow': 1, 'database.moveRowTo': 1 },
  ownOrder: { 'database.addRow, next to a row': 1, 'database.duplicateRow': 1, 'database.moveRow': 1 },
};

/** The commands about rows, and a new row next to another. */
const ROW_COMMANDS: Record<string, (index: number, made: string) => AgentCommand | AgentCommand[]> = {
  ...Object.fromEntries(Object.entries(COMMANDS).filter(([name]) => name.startsWith('database.') && !READS_ROWS.includes(name))),
  'database.addRow, next to a row': i => db('addRow', { values: { name: 'New' }, after: row(i) }),
};

const setup = createHeadlessAgentSetup({ runtime: 'node' });

const idsMade = async (session: AgentSession, commands: AgentCommand[]): Promise<string[]> => {
  const result = await session.execute({ commands });

  if (!result.ok) {
    throw new Error(result.error.message);
  }

  return result.results.map(item => String(Object.values(item as Record<string, unknown>)[0]));
};

/** Blocks looked at, and ids and row keys listed, by one batch. */
const looksOf = async (document: OutputData, name: string, count: number): Promise<number> => {
  const looks = { count: 0 };
  const { get, ids } = BlockStore.prototype;

  vi.spyOn(BlockStore.prototype, 'get').mockImplementation(function (this: BlockStore, id) {
    looks.count++;

    return get.call(this, id);
  });
  vi.spyOn(BlockStore.prototype, 'ids').mockImplementation(function (this: BlockStore) {
    const all = ids.call(this);

    looks.count += all.length;

    return all;
  });
  const { rowKeys } = DocSnapshot.prototype;

  vi.spyOn(DocSnapshot.prototype, 'rowKeys').mockImplementation(function (this: DocSnapshot, ...of) {
    return new Proxy(rowKeys.apply(this, of), {
      get: (list, key): unknown => {
        looks.count += typeof key === 'string' && /^\d+$/.test(key) ? 1 : 0;

        return Reflect.get(list, key);
      },
    });
  });
  const session = createDocumentAgentSession({
    document: loadStoredDocument(document, setup.richTextFieldsFor), tools: setup.tools, contract: setup.contract,
    actor: { id: 'agent', name: 'Agent', kind: 'agent' }, ports: setup.ports,
  });

  const need = MADE[NEEDS[name] ?? ''];
  const made = need === undefined ? [] : await idsMade(session, each(count, need));
  const commands = each(count, index => (COMMANDS[name] ?? ROW_COMMANDS[name])?.(index, made[index] ?? '') ?? []).flat();

  looks.count = 0;
  const result = await session.execute({ commands });

  vi.restoreAllMocks();
  expect(result.ok ? undefined : result.error).toBeUndefined();

  return looks.count;
};

/** Looks each further command costs per block the document gains. A walk per command is 1 or more. */
const looksPerCommandAndBlock = async (name: string, sizes: [OutputData, OutputData], grown: number): Promise<number> => {
  const cost = (document: OutputData, count: number): Promise<number> => looksOf(document, name, count);
  const growth = async (count: number): Promise<number> => await cost(sizes[1], count) - await cost(sizes[0], count);

  return (await growth(MANY) - await growth(FEW)) / (grown * (MANY - FEW));
};

describe('a command in a batch never walks the document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has a case for every command the servers run', () => {
    const offered = setup.contract.commands.filter(command => command.available).map(command => command.name);

    expect([...Object.keys(COMMANDS), ...NOT_BATCHED].sort()).toEqual(offered.sort());
  });

  it.each(Object.keys(COMMANDS))('%s', async (name) => {
    expect(await looksPerCommandAndBlock(name, [seed(SMALL), seed(LARGE)], LARGE - SMALL)).toBeLessThan(0.1);
  });

  it.each(Object.keys(COMMANDS).filter(name => name.startsWith('database.') && !READS_ROWS.includes(name)))('%s does not walk the rows', async (name) => {
    expect(await looksPerCommandAndBlock(name, [seed(1, SMALL), seed(1, 4 * SMALL)], 3 * SMALL)).toBeLessThan(0.1);
  });

  it.each(READS_ROWS)('%s reads the rows a few times at most', async (name) => {
    expect(await looksPerCommandAndBlock(name, [seed(1, SMALL), seed(1, 4 * SMALL)], 3 * SMALL)).toBeLessThan(2.5);
  });

  describe.each(['subItems', 'ownOrder'] as const)('in a database with %s', (rowsWith) => {
    it.each(Object.keys(ROW_COMMANDS))('%s reads no more rows than it does today', async (name) => {
      const sizes: [OutputData, OutputData] = [seed(1, SMALL, 2, rowsWith), seed(1, 4 * SMALL, 2, rowsWith)];

      expect(await looksPerCommandAndBlock(name, sizes, 3 * SMALL)).toBeLessThan((READS_ROWS_WITH[rowsWith][name] ?? 0) + 0.1);
    });
  });
});
