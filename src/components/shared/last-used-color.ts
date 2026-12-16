/**
 * The colour Cmd+Shift+H applies: the last one the user picked, as a block
 * colour or a text highlight. One store for both, like Notion's
 * `recentlyUsedHighlightColors`. Kept in memory only.
 */
import { DEFAULT_HIGHLIGHT_BACKGROUND } from '../../shared/agent/mark-input';
import type { BlockColorData } from './block-color';

export interface LastUsedColor {
  field: keyof BlockColorData;
  /** Preset name, e.g. 'red'. */
  name: string;
}

const DEFAULT_COLOR: LastUsedColor = { field: 'backgroundColor', name: DEFAULT_HIGHLIGHT_BACKGROUND };

const store = { last: DEFAULT_COLOR };

export const lastUsedColor = (): LastUsedColor => store.last;

export const rememberColor = (field: keyof BlockColorData, name: string): void => {
  store.last = { field, name };
};

export const resetLastUsedColor = (): void => {
  store.last = DEFAULT_COLOR;
};
