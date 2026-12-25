/**
 * A to-do reserves a box at the end of its first line, as Notion's to-do does. The
 * box holds the "Add assignee" and "Add due date" buttons and the values once set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API } from '../../../../types';
import { ListItem } from '../../../../src/tools/list';
import type { ListItemData } from '../../../../src/tools/list/types';
import { TODO_DATES, TODO_PEOPLE } from '../../../../src/shared/todo-meta';

const t = (key: string, vars?: Record<string, string | number>): string =>
  vars === undefined ? key : `${key} ${Object.values(vars).join(',')}`;

const createApi = (people: boolean, dates: boolean): API => ({
  i18n: { t, has: () => false, getLocale: () => 'en-US' },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: {
    getById: vi.fn().mockReturnValue(null),
    getBlockIndex: vi.fn().mockReturnValue(0),
    getBlockByIndex: vi.fn().mockReturnValue(undefined),
    getBlocksCount: vi.fn().mockReturnValue(1),
    getCurrentBlockIndex: vi.fn().mockReturnValue(0),
  },
  [TODO_PEOPLE]: people,
  [TODO_DATES]: dates,
} as unknown as API);

const createItem = (data: Partial<ListItemData>, options: { people?: boolean; dates?: boolean; readOnly?: boolean } = {}): ListItem => new ListItem({
  data: { text: 'Item', style: 'checklist', ...data },
  config: {},
  api: createApi(options.people ?? true, options.dates ?? true),
  readOnly: options.readOnly ?? false,
  block: { id: 'l', dispatchChange: vi.fn() } as never,
});

const boxOf = (element: HTMLElement): HTMLElement => {
  const box = element.querySelector<HTMLElement>('[data-blok-todo-box]');

  if (box === null) {
    throw new Error('to-do has no box');
  }

  return box;
};

const labels = (box: HTMLElement): string[] =>
  [...box.querySelectorAll('button')].map((button) => button.getAttribute('aria-label') ?? '');

describe('to-do assignee and due date box', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sits before the text, outside it, in a wrapper beside the checkbox', () => {
    const element = createItem({}).render();
    const box = boxOf(element);
    const text = element.querySelector<HTMLElement>('[data-blok-testid="list-checklist-content"]');
    const row = element.querySelector<HTMLElement>('[role="listitem"]');

    expect(text).not.toBeNull();
    expect(box.contains(text)).toBe(false);
    expect(box.nextElementSibling).toBe(text);
    expect(box.parentElement?.parentElement).toBe(row);
    expect(row?.querySelector(':scope > input[type="checkbox"]')).not.toBeNull();
  });

  it('is chrome: never saved, never a mutation, never editable text', () => {
    const box = boxOf(createItem({}).render());

    expect(box.getAttribute('data-blok-mutation-free')).toBe('true');
    expect(box.hasAttribute('data-blok-chrome')).toBe(true);
    expect(box.hasAttribute('contenteditable')).toBe(false);
  });

  it('keeps the box out of the saved text', () => {
    const item = createItem({ due: '2026-12-24' });

    item.render();

    expect(item.save().text).toBe('Item');
  });

  it.each(['unordered', 'ordered'] as const)('a %s item has no box', (style) => {
    expect(createItem({ style }).render().querySelector('[data-blok-todo-box]')).toBeNull();
  });

  it('offers both Add buttons when the editor has people', () => {
    expect(labels(boxOf(createItem({}).render()))).toEqual(['tools.list.addAssignee', 'tools.list.addDueDate']);
  });

  it('offers only Add due date without people', () => {
    expect(labels(boxOf(createItem({}, { people: false }).render()))).toEqual(['tools.list.addDueDate']);
  });

  it('offers no Add due date with dates off', () => {
    expect(labels(boxOf(createItem({}, { dates: false }).render()))).toEqual(['tools.list.addAssignee']);
  });

  it('still shows a due date that is set, with dates off', () => {
    const box = boxOf(createItem({ due: '2026-12-24' }, { dates: false }).render());

    expect(box.querySelector('[data-blok-todo-due]')?.textContent).toBe('Dec 24');
  });

  it('offers no Add button when read-only', () => {
    expect(boxOf(createItem({}, { readOnly: true }).render()).querySelector('[data-blok-todo-add]')).toBeNull();
  });

  it('shows a set due date as a short date, its Add button gone', () => {
    const box = boxOf(createItem({ due: '2026-12-24' }).render());
    const due = box.querySelector<HTMLElement>('[data-blok-todo-due]');

    expect(due?.textContent).toBe('Dec 24');
    expect(due?.getAttribute('aria-label')).toBe('tools.list.dueLabel Dec 24');
    expect(box.querySelector('[data-blok-todo-add="due"]')).toBeNull();
  });

  it('shows set assignees as one button that names their ids for core to paint', () => {
    const box = boxOf(createItem({ assignees: [{ id: 'u1' }, { id: 'u2' }] }).render());
    const assignee = box.querySelector<HTMLElement>('[data-blok-todo-assignee]');

    expect(assignee?.getAttribute('data-blok-todo-assignee')).toBe('u1 u2');
    expect(box.querySelector('[data-blok-todo-add="assignee"]')).toBeNull();
  });

  it('puts Add buttons before set values, the assignee before the date', () => {
    const box = boxOf(createItem({ assignees: [{ id: 'u1' }] }).render());

    expect([...box.children].map((child) => child.getAttribute('data-blok-todo-add') ?? (child.hasAttribute('data-blok-todo-due') ? 'due-value' : 'assignee-value')))
      .toEqual(['due', 'assignee-value']);

    const both = boxOf(createItem({ assignees: [{ id: 'u1' }], due: '2026-12-24' }).render());

    expect([...both.children].map((child) => (child.hasAttribute('data-blok-todo-due') ? 'due' : 'assignee'))).toEqual(['assignee', 'due']);
  });

  it('read-only keeps set values, disabled', () => {
    const box = boxOf(createItem({ due: '2026-12-24' }, { readOnly: true }).render());

    expect(box.querySelector<HTMLButtonElement>('[data-blok-todo-due]')?.disabled).toBe(true);
  });

  it('repaints in place on setTodoMeta and on setData', () => {
    const item = createItem({});
    const element = item.render();

    document.createElement('div').appendChild(element);
    item.setTodoMeta({ due: '2026-12-24' });
    expect(boxOf(element).querySelector('[data-blok-todo-due]')?.textContent).toBe('Dec 24');

    item.setData({ text: 'Item', style: 'checklist', checked: false });
    expect(boxOf(element).querySelector('[data-blok-todo-due]')).toBeNull();
  });

  it('setReadOnly drops and brings back the Add buttons', () => {
    const item = createItem({});
    const element = item.render();

    item.setReadOnly(true);
    expect(boxOf(element).querySelector('[data-blok-todo-add]')).toBeNull();
    item.setReadOnly(false);
    expect(boxOf(element).querySelector('[data-blok-todo-add]')).not.toBeNull();
  });
});
