import { describe, it, expect } from 'vitest';
import { layoutFirstGroups, MAX_PRIMARY_ROWS, takesBlockColor, titleEntryFor } from '../../../../../src/components/modules/toolbar/block-menu-frame';
import type { MenuConfigItem } from '../../../../../types/tools';
import type { ToolboxConfigEntry } from '../../../../../types';

const row = (name: string): MenuConfigItem => ({ name, title: name, onActivate: (): void => undefined });
const separator = { type: 'separator' } as MenuConfigItem;
const more = (items: MenuConfigItem[]): MenuConfigItem => ({ name: 'more-options', title: 'More options', children: { items } });

const names = (items: MenuConfigItem[]): string[] => items.map((item) => ('name' in item && typeof item.name === 'string' ? item.name : '---'));
const childNames = (items: MenuConfigItem[]): string[] => {
  const folded = items.find((item) => 'name' in item && item.name === 'more-options');

  return folded !== undefined && 'children' in folded && folded.children?.items !== undefined
    ? names(folded.children.items)
    : [];
};

describe('layoutFirstGroups', () => {
  it('puts Turn into first, then the tool rows in the order the tool gave them', () => {
    const items = layoutFirstGroups({ turnInto: row('convert-to'), toolTunes: [ row('block-color') ], moreOptions: more });

    expect(names(items)).toEqual([ 'convert-to', 'block-color' ]);
  });

  it('orders declared rows by the declaration and folds the rest into More options', () => {
    const items = layoutFirstGroups({
      turnInto: null,
      toolTunes: [ row('video-alignment'), row('video-caption'), row('video-loop'), row('video-replace') ],
      rows: [ 'video-replace', 'video-caption' ],
      moreOptions: more,
    });

    expect(names(items)).toEqual([ 'video-replace', 'video-caption', 'more-options' ]);
    expect(childNames(items)).toEqual([ 'video-alignment', 'video-loop' ]);
  });

  it('shows five rows and folds the rest when more than five primary rows pass, Turn into counted', () => {
    const tunes = [ 'a', 'b', 'c', 'd', 'e' ].map(row);
    const items = layoutFirstGroups({ turnInto: row('convert-to'), toolTunes: tunes, moreOptions: more });

    expect(MAX_PRIMARY_ROWS).toBe(5);
    expect(names(items)).toEqual([ 'convert-to', 'a', 'b', 'c', 'd', 'more-options' ]);
    expect(childNames(items)).toEqual([ 'e' ]);
  });

  it('keeps exactly five primary rows unfolded', () => {
    const items = layoutFirstGroups({ turnInto: row('convert-to'), toolTunes: [ 'a', 'b', 'c', 'd' ].map(row), moreOptions: more });

    expect(names(items)).toEqual([ 'convert-to', 'a', 'b', 'c', 'd' ]);
  });

  it('puts folded primary rows before the undeclared ones in More options', () => {
    const items = layoutFirstGroups({
      turnInto: null,
      toolTunes: [ 'x', 'a', 'b', 'c', 'd', 'e', 'f' ].map(row),
      rows: [ 'a', 'b', 'c', 'd', 'e', 'f' ],
      moreOptions: more,
    });

    expect(names(items)).toEqual([ 'a', 'b', 'c', 'd', 'e', 'more-options' ]);
    expect(childNames(items)).toEqual([ 'f', 'x' ]);
  });

  it('puts lead rows before Turn into', () => {
    const items = layoutFirstGroups({
      turnInto: row('convert-to'),
      toolTunes: [ row('page-turn-into-inline-database'), row('block-color') ],
      lead: [ 'page-turn-into-inline-database' ],
      moreOptions: more,
    });

    expect(names(items)).toEqual([ 'page-turn-into-inline-database', 'convert-to', 'block-color' ]);
  });

  it('keeps the groups a tool splits off with a separator as groups of their own', () => {
    const items = layoutFirstGroups({
      turnInto: row('convert-to'),
      toolTunes: [ row('block-color'), separator, row('page-open-new-tab') ],
      moreOptions: more,
    });

    expect(names(items)).toEqual([ 'convert-to', 'block-color', '---', 'page-open-new-tab' ]);
  });

  it('adds a core Color row after Turn into', () => {
    const items = layoutFirstGroups({ turnInto: row('convert-to'), color: row('block-color'), toolTunes: [], moreOptions: more });

    expect(names(items)).toEqual([ 'convert-to', 'block-color' ]);
  });

  it('returns nothing for a block with no rows of its own and no Turn into', () => {
    expect(layoutFirstGroups({ turnInto: null, toolTunes: [], moreOptions: more })).toEqual([]);
  });

  it('starts with the open-in group when the first group is empty', () => {
    const items = layoutFirstGroups({ turnInto: null, toolTunes: [ separator, row('open') ], moreOptions: more });

    expect(names(items)).toEqual([ 'open' ]);
  });
});

describe('titleEntryFor', () => {
  const heading = (level: number, toggle = false): ToolboxConfigEntry => ({ titleKey: `${toggle ? 'toggleHeading' : 'heading'}${level}`, data: toggle ? { level, isToggleable: true } : { level } });
  const toolbox = [ heading(1), heading(2), heading(1, true), heading(2, true) ];

  it('names a heading by its level', () => {
    expect(titleEntryFor(toolbox, { text: '', level: 2 })?.titleKey).toBe('heading2');
  });

  it('names a toggle heading as its plain heading, as Notion does', () => {
    expect(titleEntryFor(toolbox, { text: '', level: 1, isToggleable: true })?.titleKey).toBe('heading1');
  });

  it('names a list by its style', () => {
    const lists: ToolboxConfigEntry[] = [ { titleKey: 'bulletedList', data: { style: 'unordered' } }, { titleKey: 'numberedList', data: { style: 'ordered' } } ];

    expect(titleEntryFor(lists, { text: '', style: 'ordered' })?.titleKey).toBe('numberedList');
  });

  it('takes the first entry when none matches the data', () => {
    expect(titleEntryFor([ { titleKey: 'image' } ], { url: 'x' })?.titleKey).toBe('image');
    expect(titleEntryFor(undefined, {})).toBeUndefined();
  });
});

describe('takesBlockColor', () => {
  it('is true when the tool sanitizer lets a colour key through', () => {
    expect(takesBlockColor({ tool: { sanitizeConfig: { text: {}, backgroundColor: false } } })).toBe(true);
    expect(takesBlockColor({ tool: { sanitizeConfig: { url: {} } } })).toBe(false);
  });
});
