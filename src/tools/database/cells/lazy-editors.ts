import { onDemand } from '../../../components/utils/on-demand';
import { whenIdle } from '../../../components/utils/slices';
import type { PropertyType } from '../types';

export const lateEditors = /* @__PURE__ */ onDemand(() => import('./late-editors'));

const warmed = { done: false };

/** Downloads, when the browser is idle, the editors these columns need, so the first click on a cell opens at once. */
export const warmCellEditors = (types: readonly PropertyType[]): void => {
  if (warmed.done || !types.some((type) => type === 'date' || type === 'person')) return;
  warmed.done = true;
  whenIdle(() => void lateEditors.load().catch(() => undefined));
};
