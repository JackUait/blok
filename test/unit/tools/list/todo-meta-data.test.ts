/**
 * A to-do keeps an assignee list and a due date in its data, as Notion's to-do does.
 * Only a to-do keeps them; every other list style drops them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API } from '../../../../types';
import { ListItem } from '../../../../src/tools/list';
import type { ListItemData } from '../../../../src/tools/list/types';
import { normalizeListItemData } from '../../../../src/tools/list/data-normalizer';

const createApi = (): API => ({
  i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en' },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: {
    getById: vi.fn().mockReturnValue(null),
    getBlockIndex: vi.fn().mockReturnValue(0),
    getBlockByIndex: vi.fn().mockReturnValue(undefined),
    getBlocksCount: vi.fn().mockReturnValue(1),
    getCurrentBlockIndex: vi.fn().mockReturnValue(0),
  },
} as unknown as API);

const createItem = (data: Partial<ListItemData>): ListItem => new ListItem({
  data: { text: 'Item', style: 'checklist', ...data },
  config: {},
  api: createApi(),
  readOnly: false,
  block: { id: 'l', dispatchChange: vi.fn() } as never,
});

describe('to-do assignees and due date: data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('the normalizer keeps them on a to-do', () => {
    expect(normalizeListItemData({ text: 'a', style: 'checklist', assignees: [{ id: 'u1' }], due: '2026-12-24' }, {})).toMatchObject({
      assignees: [{ id: 'u1' }],
      due: '2026-12-24',
    });
  });

  it('the normalizer drops them on a bullet', () => {
    const data = normalizeListItemData({ text: 'a', style: 'unordered', assignees: [{ id: 'u1' }], due: '2026-12-24' }, {});

    expect(data).not.toHaveProperty('assignees');
    expect(data).not.toHaveProperty('due');
  });

  it('a rendered to-do saves them', () => {
    const item = createItem({ assignees: [{ id: 'u1' }], due: '2026-12-24' });

    item.render();

    expect(item.save()).toEqual({ text: 'Item', style: 'checklist', checked: false, assignees: [{ id: 'u1' }], due: '2026-12-24' });
  });

  it('a to-do without them saves neither key', () => {
    const item = createItem({});

    item.render();

    expect(item.save()).toEqual({ text: 'Item', style: 'checklist', checked: false });
  });

  it('validate accepts a to-do that has them', () => {
    const item = createItem({});

    expect(item.validate({ text: 'a', style: 'checklist', assignees: [{ id: 'u1' }], due: '2026-12-24' })).toBe(true);
  });

  it('setData with a record that lacks them clears them, as an undo of "add" does', () => {
    const item = createItem({ assignees: [{ id: 'u1' }], due: '2026-12-24' });

    document.createElement('div').appendChild(item.render());

    expect(item.setData({ text: 'Item', style: 'checklist', checked: false })).toBe(true);
    expect(item.save()).toEqual({ text: 'Item', style: 'checklist', checked: false });
  });

  it('setData with them sets them in place', () => {
    const item = createItem({});
    const host = document.createElement('div');

    host.appendChild(item.render());

    expect(item.setData({ text: 'Item', style: 'checklist', checked: false, assignees: [{ id: 'u2' }], due: '2027-01-02' })).toBe(true);
    expect(item.save()).toMatchObject({ assignees: [{ id: 'u2' }], due: '2027-01-02' });
  });

  it('setTodoMeta changes only the keys it is given', () => {
    const item = createItem({ assignees: [{ id: 'u1' }], due: '2026-12-24' });

    item.render();
    item.setTodoMeta({ due: '2027-01-02' });
    expect(item.save()).toMatchObject({ assignees: [{ id: 'u1' }], due: '2027-01-02' });

    item.setTodoMeta({ assignees: [] });
    item.setTodoMeta({ due: null });
    expect(item.save()).toEqual({ text: 'Item', style: 'checklist', checked: false });
  });

  it('setTodoMeta adds an assignee once', () => {
    const item = createItem({ assignees: [{ id: 'u1' }] });

    item.render();
    item.setTodoMeta({ addAssignee: 'u2' });
    item.setTodoMeta({ addAssignee: 'u1' });

    expect(item.save()).toMatchObject({ assignees: [{ id: 'u1' }, { id: 'u2' }] });
  });

  it('setTodoMeta does nothing on a bullet', () => {
    const item = createItem({ style: 'unordered' });

    item.render();
    item.setTodoMeta({ due: '2027-01-02', addAssignee: 'u1' });

    expect(item.save()).toEqual({ text: 'Item', style: 'unordered' });
  });
});
