/**
 * A cell editor holds text the document does not have yet, or no longer does.
 * Collaboration tells the others, so none of them takes the cell away.
 */
export const CellTyping = 'cell typing';

export interface CellTypingPayload {
  /** The database and the row the open cell belongs to. Null once the editor closed. */
  blockIds: string[] | null;
}
