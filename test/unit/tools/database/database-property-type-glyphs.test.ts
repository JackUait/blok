import { describe, expect, it } from 'vitest';
import * as icons from '../../../../src/components/icons';
import { propertyTypeMeta } from '../../../../src/tools/database/database-property-types';
import type { PropertyType } from '../../../../src/tools/database/types';

// Notion's type glyphs, read from its "Select type" menu and column headers
// (feel/findings-table T04, T21; shots 02-notion-addprop-menu, 13-notion-header-ctx),
// and its add-property menu for the advanced types. Drawn in Blok's line style.
const NOTION_GLYPHS: Array<[PropertyType, string]> = [
  ['title', 'IconLetterCase20'],
  ['text', 'IconTextLines20'],
  ['richText', 'IconTextLines20'],
  ['number', 'IconHash20'],
  ['select', 'IconSelectCircle20'],
  ['multiSelect', 'IconListBulleted20'],
  ['status', 'IconStatusCircle20'],
  ['date', 'IconCalendar20'],
  ['person', 'IconPeople20'],
  ['files', 'IconPaperclip20'],
  ['checkbox', 'IconCheckbox20'],
  ['url', 'IconLink20'],
  ['phone', 'IconPhone20'],
  ['email', 'IconAt20'],
  ['formula', 'IconSigma20'],
  ['relation', 'IconArrowDiagonal20'],
  ['rollup', 'IconSearch20'],
  ['createdTime', 'IconClock20'],
  ['lastEditedTime', 'IconClock20'],
  ['createdBy', 'IconUserCircle20'],
  ['lastEditedBy', 'IconUserCircle20'],
  ['button', 'IconCursorButton20'],
  ['place', 'IconEmojiMap20'],
  ['uniqueId', 'IconNumero20'],
];

const iconByName = (name: string): string | undefined =>
  Object.entries(icons).find(([key]) => key === name)?.[1] as string | undefined;

describe('property type glyphs follow Notion', () => {
  it.each(NOTION_GLYPHS)('%s shows %s', (type, name) => {
    const icon = iconByName(name);

    expect(icon, `${name} is exported`).toBeDefined();
    expect(propertyTypeMeta(type).icon).toBe(icon);
  });

  it('gives title and text different glyphs', () => {
    expect(propertyTypeMeta('title').icon).not.toBe(propertyTypeMeta('text').icon);
  });
});
