import type { OnDemand } from './on-demand';
import { eachToolClass } from './tool-classes';

/**
 * Code only editing needs, that a tool downloads when it is first used. A tool
 * lists it as a static getter, `static get 'blok.editingParts'()`, and core
 * downloads it while an editable page is idle. The key is a literal for the
 * same reason as `blok.toolSheets` (lazy-styles.ts).
 */
export const EDITING_PARTS = 'blok.editingParts';

const isPart = (value: unknown): value is OnDemand<unknown> =>
  typeof value === 'object' && value !== null && 'load' in value && typeof value.load === 'function';

/** Every part the tools of a `tools` config list, each once. */
export const editingPartsOf = (tools: unknown): Array<OnDemand<unknown>> => {
  const found = new Set<OnDemand<unknown>>();

  eachToolClass(tools, (toolClass) => {
    const declared: unknown = Reflect.get(toolClass, EDITING_PARTS);

    if (Array.isArray(declared)) {
      declared.filter(isPart).forEach((part) => found.add(part));
    }
  });

  return [...found];
};
