import { jsonCopy } from './dashboard';
import type { DatabaseViewConfig } from './types';

/** Lists every view reader counts on, that a host's saved view may lack. */
const VIEW_LISTS = ['sorts', 'filters', 'visibleProperties'] as const;

/** What a view had saved in place of a list: nothing, or null. Kept beside the view, so it is never saved. */
const savedInstead = new WeakMap<DatabaseViewConfig, Map<string, unknown>>();

/** Gives the view an empty list where it lacks one. Mutates `view`. */
export const fillViewLists = (view: DatabaseViewConfig): void => {
  const instead = new Map(savedInstead.get(view));

  for (const key of VIEW_LISTS) {
    const value: unknown = Reflect.get(view, key);

    if (Array.isArray(value)) continue;
    instead.set(key, value);
    Reflect.set(view, key, []);
  }
  if (instead.size > 0) savedInstead.set(view, instead);
};

/** Saved views as Blok uses them: own copies, each with every list. */
export const readSavedViews = (views: readonly DatabaseViewConfig[]): DatabaseViewConfig[] => views.map((saved) => {
  const view = jsonCopy(saved);
  const known = savedInstead.get(saved);

  if (known !== undefined) savedInstead.set(view, known);
  fillViewLists(view);

  return view;
});

/** The views to save: a list that was not there and is still empty goes out as it came in. */
export const viewsToSave = (views: readonly DatabaseViewConfig[]): DatabaseViewConfig[] => views.map((view) => {
  const saved = jsonCopy(view);

  for (const [key, value] of savedInstead.get(view) ?? []) {
    const list: unknown = Reflect.get(saved, key);

    if (!Array.isArray(list) || list.length > 0) continue;
    if (value === undefined) Reflect.deleteProperty(saved, key);
    else Reflect.set(saved, key, value);
  }

  return saved;
});
