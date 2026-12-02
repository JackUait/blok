import { describe, expect, it } from 'vitest';

import ru from '../../../../src/components/i18n/locales/ru.json';

// These rows sit in menus of the 220 family (view tab, peek mode, view settings, video).
// In Russian a row fits the 248 step only if its label is at most 196px at 14px,
// which is 24 Cyrillic characters in the menu font (measured in Chromium).
const MAX_CHARS = 24;

const KEYS = [
  'tools.database.layoutCopyLinkToView',
  'tools.database.settingsCopyLink',
  'tools.database.peekEditViewDefault',
  'tools.database.hideDataSourceTitles',
  'tools.video.ctxStats',
] as const;

describe('Russian view menu labels', () => {
  it.each(KEYS)('%s is short enough for the 248 step', (key) => {
    const value = (ru as Record<string, string>)[key];

    expect(value.length).toBeLessThanOrEqual(MAX_CHARS);
  });
});
