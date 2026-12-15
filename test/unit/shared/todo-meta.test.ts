import { describe, expect, it } from 'vitest';

import { todoMetaFields } from '../../../src/shared/todo-meta';
import { normalizeList } from '../../../src/shared/tool-actions/load-defaults';

describe('todoMetaFields', () => {
  it('keeps assignees and a due date on a to-do', () => {
    expect(todoMetaFields('checklist', [{ id: 'u1' }, { id: 'u2' }], '2026-12-24')).toEqual({
      assignees: [{ id: 'u1' }, { id: 'u2' }],
      due: '2026-12-24',
    });
  });

  it('drops both on any other list style', () => {
    expect(todoMetaFields('unordered', [{ id: 'u1' }], '2026-12-24')).toEqual({});
    expect(todoMetaFields('ordered', [{ id: 'u1' }], '2026-12-24')).toEqual({});
  });

  it('drops malformed and repeated assignees, an empty list and an empty date', () => {
    expect(todoMetaFields('checklist', [{ id: 'u1' }, { id: '' }, 'u2', null, { id: 'u1' }, { name: 'x' }], '')).toEqual({
      assignees: [{ id: 'u1' }],
    });
    expect(todoMetaFields('checklist', [], 42)).toEqual({});
    expect(todoMetaFields('checklist', 'u1', undefined)).toEqual({});
  });

  it('keeps only the id of an assignee', () => {
    expect(todoMetaFields('checklist', [{ id: 'u1', name: 'Ann' }], undefined)).toEqual({ assignees: [{ id: 'u1' }] });
  });
});

describe('normalizeList with to-do fields', () => {
  it('drops them from a non-checklist item a read shows', () => {
    expect(normalizeList({ text: 'a', style: 'unordered', assignees: [{ id: 'u1' }], due: '2026-12-24' })).toEqual({ text: 'a', style: 'unordered' });
  });

  it('keeps them on a to-do', () => {
    expect(normalizeList({ text: 'a', style: 'checklist', assignees: [{ id: 'u1' }], due: '2026-12-24' })).toEqual({
      text: 'a', style: 'checklist', checked: false, assignees: [{ id: 'u1' }], due: '2026-12-24',
    });
  });
});

describe('the list data schema', () => {
  it('lets an agent write a to-do\'s assignees and due date', async () => {
    const { LIST_DATA } = await import('../../../src/shared/tool-descriptions/list');

    expect(Object.keys(LIST_DATA.properties)).toEqual(expect.arrayContaining(['assignees', 'due']));
  });
});
