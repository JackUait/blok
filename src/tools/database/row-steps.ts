/** An arrow's move through a view's rows (RULES C8). */
export type RowMove = 'enter-first' | 'enter-last' | 'next' | 'previous';

/**
 * The row an arrow picks next, in the order the view shows its rows; null
 * when there is none (an empty view, or past the first or last row).
 * @param rows - the shown row ids, top to bottom
 * @param picked - the row the arrow picked last
 * @param move - the arrow's move
 */
export const rowPickAfter = (rows: readonly string[], picked: string | null, move: RowMove): string | null => {
  if (move === 'enter-first' || move === 'enter-last') {
    return (move === 'enter-first' ? rows[0] : rows.at(-1)) ?? null;
  }
  const index = picked === null ? -1 : rows.indexOf(picked);

  if (index === -1) {
    return null;
  }

  return rows[index + (move === 'next' ? 1 : -1)] ?? null;
};
