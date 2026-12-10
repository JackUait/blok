import type { CalloutData } from './types';

const STORAGE_KEY = 'blok-callout-colors';
const EMOJI_KEY = 'blok-callout-emoji';

type CalloutColors = Pick<CalloutData, 'textColor' | 'backgroundColor'>;

/** `picked` is false until a color was ever chosen, so a first callout can take Notion's gray. */
type RememberedColors = CalloutColors & { picked: boolean };

const colorOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const NONE: RememberedColors = { textColor: null, backgroundColor: null, picked: false };

/** The colors picked last in any callout, or none. */
export function loadRememberedColors(): RememberedColors {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

    if (typeof parsed !== 'object' || parsed === null) {
      return NONE;
    }

    const stored = parsed as Record<string, unknown>;

    return { textColor: colorOrNull(stored.textColor), backgroundColor: colorOrNull(stored.backgroundColor), picked: true };
  } catch {
    return NONE;
  }
}

export function rememberColors(colors: CalloutColors): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ textColor: colors.textColor, backgroundColor: colors.backgroundColor }));
  } catch {
    // Storage full or blocked: the next callout simply starts plain.
  }
}

/** The icon picked last in any callout ('' when it was removed), or undefined when none was. */
export function loadRememberedEmoji(): string | undefined {
  try {
    const stored = localStorage.getItem(EMOJI_KEY);

    return stored === null ? undefined : stored;
  } catch {
    return undefined;
  }
}

export function rememberEmoji(emoji: string): void {
  try {
    localStorage.setItem(EMOJI_KEY, emoji);
  } catch {
    // Storage full or blocked: the next callout simply gets the light bulb.
  }
}
