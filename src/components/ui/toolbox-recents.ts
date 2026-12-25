import type { BlokConfig } from '@/types';

const DEFAULT_KEY = 'blok-recent-blocks';

/** More than the group shows, so entries this editor lacks leave no gap. */
const STORED_LIMIT = 12;

/**
 * Where the picks are kept, or null when the host turned the group off.
 * @param setting - the `recentBlocks` config
 */
export const recentsKeyOf = (setting: BlokConfig['recentBlocks']): string | null => {
  if (setting === false) {
    return null;
  }

  return typeof setting === 'object' ? setting.storageKey : DEFAULT_KEY;
};

/** Names of the entries picked last, newest first. */
export const recentEntryNames = (key: string): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');

    return Array.isArray(stored) ? stored.filter((name): name is string => typeof name === 'string') : [];
  } catch {
    return [];
  }
};

export const recordRecentEntry = (key: string, name: string): void => {
  const names = [name, ...recentEntryNames(key).filter((other) => other !== name)].slice(0, STORED_LIMIT);

  try {
    localStorage.setItem(key, JSON.stringify(names));
  } catch {
    // No storage (private mode, full): the group just does not grow.
  }
};
