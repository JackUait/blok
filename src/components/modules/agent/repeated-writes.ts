import type { Edit } from '../../../../types/agent';

type BlockOf = (id: string) => { name: string; parentId: string | null } | undefined;

/**
 * The edits without the data writes of a table that a later write of it covers,
 * while only its own children come and go in between. A batch that deletes many
 * lines of a table writes the whole grid after each line. Only tables: a
 * database tells the host of each write of a row.
 * @param edits - the plan's edits
 * @param blockOf - the present block; undefined when there is none
 */
export const withoutRepeatedWrites = (edits: readonly Edit[], blockOf: BlockOf): Edit[] => {
  const kept: Edit[] = [];
  const later: { id?: string; fields: ReadonlySet<string> } = { fields: new Set() };

  // From the end: a write is a repeat when a later one covers it.
  for (const edit of [...edits].reverse()) {
    if (edit.op === 'setData' && edit.id === later.id && Object.keys(edit.patch).every(field => later.fields.has(field))) {
      continue;
    }
    kept.push(edit);
    if (edit.op === 'setData') {
      Object.assign(later, { id: blockOf(edit.id)?.name === 'table' ? edit.id : undefined, fields: new Set(Object.keys(edit.patch)) });
      continue;
    }
    const parentId = edit.op === 'insert' ? edit.parentId : edit.op === 'remove' && blockOf(edit.id)?.parentId;

    if (parentId !== later.id) {
      Object.assign(later, { id: undefined });
    }
  }

  return kept.reverse();
};
