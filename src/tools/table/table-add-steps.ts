/**
 * How many columns or rows a drag on an add bar or the corner adds (positive)
 * or removes (negative). Notion's rule: a column per 120px after a 30px dead
 * zone, a row per 32px after an 8px one. Both add bars and the corner share it.
 */
const COLUMN_DEAD_ZONE = 30;
const COLUMN_STEP = 120;
const ROW_DEAD_ZONE = 8;
const ROW_STEP = 32;

const steps = (delta: number, deadZone: number, step: number): number => {
  const count = delta > 0
    ? Math.ceil((delta - deadZone) / step)
    : Math.floor((delta + deadZone) / step);

  // Math.ceil of a small negative is -0.
  return count === 0 ? 0 : count;
};

export const columnSteps = (delta: number): number => steps(delta, COLUMN_DEAD_ZONE, COLUMN_STEP);

export const rowSteps = (delta: number): number => steps(delta, ROW_DEAD_ZONE, ROW_STEP);
