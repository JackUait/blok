const STORAGE_KEY = 'blok-recent-blocks';

/** More than the group shows, so entries this editor lacks leave no gap. */
const STORED_LIMIT = 12;

/** Names of the entries picked last, newest first. */
export const recentEntryNames = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');

    return Array.isArray(stored) ? stored.filter((name): name is string => typeof name === 'string') : [];
  } catch {
    return [];
  }
};

export const recordRecentEntry = (name: string): void => {
  const names = [name, ...recentEntryNames().filter((other) => other !== name)].slice(0, STORED_LIMIT);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(names));
  } catch {
    // No storage (private mode, full): the group just does not grow.
  }
};
