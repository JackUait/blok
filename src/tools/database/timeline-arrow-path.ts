/** How far each corner reaches along its two sides. */
const CORNER = 16;

/**
 * A saved dependency arrow, as Notion draws it (r5-notion.md §1, w1-saved.json
 * and w1-drag2.json): out of the source end 1px inside it, 5px along, then a
 * line through two turning points 16px past the source and 16px before the
 * target's run-in, each rounded over 16px of its sides, and an open chevron
 * whose tip stops 3px short of the target start. A target that starts before
 * the source ends gets the same pieces as an S.
 * @param x0 - the source bar's end
 * @param y0 - the source row's middle
 * @param x1 - the target bar's start
 * @param y1 - the target row's middle
 */
export const dependencyArrow = (x0: number, y0: number, x1: number, y1: number): { line: string; head: string } => {
  const out = x0 + 4;
  const into = x1 - 8;
  const head = `${into},${y1 - 6} ${x1 - 3},${y1} ${into},${y1 + 6}`;
  const turnX = out + CORNER;
  const backX = into - CORNER;
  const length = Math.hypot(backX - turnX, y1 - y0);

  if (length === 0) {
    return { line: `M ${x0 - 1} ${y0} L ${x1 - 4.5} ${y1}`, head };
  }

  // A run shorter than two corners shares itself between them.
  const reach = Math.min(CORNER, length / 2);
  const dx = (backX - turnX) / length;
  const dy = (y1 - y0) / length;
  const at = (x: number, y: number, by: number): string => `${x + dx * by} ${y + dy * by}`;
  const line = [
    `M ${x0 - 1} ${y0}`,
    `L ${out} ${y0}`,
    `C ${turnX - CORNER / 2} ${y0} ${at(turnX, y0, reach / 2)} ${at(turnX, y0, reach)}`,
    `L ${at(backX, y1, -reach)}`,
    `C ${at(backX, y1, -reach / 2)} ${into - CORNER / 2} ${y1} ${into} ${y1}`,
    `L ${x1 - 4.5} ${y1}`,
  ].join(' ');

  return { line, head };
};
