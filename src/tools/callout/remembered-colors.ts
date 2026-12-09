import type { CalloutData } from './types';

const STORAGE_KEY = 'blok-callout-colors';

type CalloutColors = Pick<CalloutData, 'textColor' | 'backgroundColor'>;

const colorOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** The colors picked last in any callout, or none. */
export function loadRememberedColors(): CalloutColors {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

    if (typeof parsed !== 'object' || parsed === null) {
      return { textColor: null, backgroundColor: null };
    }

    const stored = parsed as Record<string, unknown>;

    return { textColor: colorOrNull(stored.textColor), backgroundColor: colorOrNull(stored.backgroundColor) };
  } catch {
    return { textColor: null, backgroundColor: null };
  }
}

export function rememberColors(colors: CalloutColors): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ textColor: colors.textColor, backgroundColor: colors.backgroundColor }));
  } catch {
    // Storage full or blocked: the next callout simply starts plain.
  }
}
