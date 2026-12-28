import type { DatabaseRow } from './types';
import { relationIdsOf } from '../../shared/database/relation-values';

/**
 * Which rows of a database link to a row, read once for a run of deletes.
 * A delete only takes links away, so later in the run a row can have lost a link it is listed for, but never gained one.
 */
export class RowLinks {
  private readonly linkers = new Map<string, Map<string, string[]>>();

  /**
   * @param rows - the rows, in the order their links are written
   * @param propertyIds - the relations that point at this same database
   */
  constructor(rows: readonly DatabaseRow[], propertyIds: readonly string[]) {
    for (const propertyId of propertyIds) {
      const to = new Map<string, string[]>();

      for (const row of rows) {
        relationIdsOf(row.properties[propertyId]).forEach((id) => {
          const from = to.get(id);

          if (from === undefined) to.set(id, [row.id]);
          else from.push(row.id);
        });
      }
      this.linkers.set(propertyId, to);
    }
  }

  /** The rows whose `propertyId` named `rowId` when the run began. */
  of(propertyId: string, rowId: string): readonly string[] {
    return this.linkers.get(propertyId)?.get(rowId) ?? [];
  }
}
