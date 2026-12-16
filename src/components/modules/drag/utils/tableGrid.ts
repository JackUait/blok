/** The box all of a table's rows cover, or null when it has none. */
export const tableGridRect = (tableHolder: HTMLElement): DOMRect | null => {
  const rows = Array.from(tableHolder.querySelectorAll('[data-blok-table-row]'))
    .map(row => row.getBoundingClientRect())
    .filter(rect => rect.height > 0);

  if (rows.length === 0) {
    return null;
  }

  const left = Math.min(...rows.map(rect => rect.left));
  const top = Math.min(...rows.map(rect => rect.top));

  return new DOMRect(left, top, Math.max(...rows.map(rect => rect.right)) - left, Math.max(...rows.map(rect => rect.bottom)) - top);
};
