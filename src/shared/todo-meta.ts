/** A to-do's assignee: an object, like a database person value, so two peers' adds merge. */
export interface TodoAssignee {
  id: string;
}

/** The assignee ids in order, each once. */
const assigneesOf = (value: unknown): TodoAssignee[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids = value.flatMap((entry: unknown) =>
    typeof entry === 'object' && entry !== null && 'id' in entry && typeof entry.id === 'string' && entry.id !== '' ? [entry.id] : []);

  return [...new Set(ids)].map((id) => ({ id }));
};

/**
 * The assignee and due date keys a list item saves. Only a to-do keeps them:
 * a collaborative document never deletes a key, so a to-do turned into a
 * bullet still holds its old ones.
 */
export const todoMetaFields = (style: unknown, assignees: unknown, due: unknown): { assignees?: TodoAssignee[]; due?: string } => {
  if (style !== 'checklist') {
    return {};
  }
  const people = assigneesOf(assignees);

  return {
    ...(people.length > 0 ? { assignees: people } : {}),
    ...(typeof due === 'string' && due !== '' ? { due } : {}),
  };
};

/** On a tool's api: whether the editor has `people` to assign. Blok's own list tool reads it. */
export const TODO_PEOPLE = Symbol.for('blok.todoPeople');

/** The same for due dates: false when the host turned `dates` off. */
export const TODO_DATES = Symbol.for('blok.todoDates');
