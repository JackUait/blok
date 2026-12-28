import type { Edit } from '../../../../types/agent';

type ParentOf = (id: string) => string | null | undefined;

/**
 * The edits without the data writes that a later write of the same block covers,
 * while only its own children come and go in between. A batch that deletes many
 * lines of a table writes the whole grid after each line.
 * @param edits - the plan's edits
 * @param parentOf - the present parent of a block; undefined when there is no such block
 */
export const withoutRepeatedWrites = (edits: readonly Edit[], parentOf: ParentOf): Edit[] => {
  const kept: Edit[] = [];
  const later: { id?: string; fields: ReadonlySet<string> } = { fields: new Set() };

  // From the end: a write is a repeat when a later one covers it.
  for (const edit of [...edits].reverse()) {
    if (edit.op === 'setData' && edit.id === later.id && Object.keys(edit.patch).every(field => later.fields.has(field))) {
      continue;
    }
    kept.push(edit);
    if (edit.op === 'setData') {
      Object.assign(later, { id: edit.id, fields: new Set(Object.keys(edit.patch)) });
      continue;
    }
    const parentId = edit.op === 'insert' ? edit.parentId : edit.op === 'remove' && parentOf(edit.id);

    if (parentId !== later.id) {
      Object.assign(later, { id: undefined });
    }
  }

  return kept.reverse();
};
