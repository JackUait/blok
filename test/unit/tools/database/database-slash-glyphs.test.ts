import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as icons from '../../../../src/components/icons';
import { DatabaseTool } from '../../../../src/tools/database';
import { VIEW_ICONS } from '../../../../src/tools/database/database-tab-bar';

describe('"/" Database section glyphs drawn after Notion (findings-creation N02)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const iconOf = (name: string): string | undefined =>
    (DatabaseTool.toolbox as Array<{ name: string; icon?: string }>).find((entry) => entry.name === name)?.icon;

  it('draws Feed, Calendar, Timeline and Form with their Notion glyphs', () => {
    expect(iconOf('feedView')).toBe(icons.IconViewFeed20);
    expect(iconOf('calendarView')).toBe(icons.IconViewCalendar20);
    expect(iconOf('timelineView')).toBe(icons.IconViewTimeline20);
    expect(iconOf('databaseForm')).toBe(icons.IconViewForm20);
  });

  it('gives Database - Inline and Linked view their own glyphs', () => {
    expect(iconOf('database')).toBe(icons.IconDatabaseInline20);
    expect(iconOf('linkedDatabase')).toBe(icons.IconDatabaseLinked20);
  });

  it('uses the same view glyphs for the view tabs', () => {
    expect(VIEW_ICONS.feed).toBe(icons.IconViewFeed20);
    expect(VIEW_ICONS.calendar).toBe(icons.IconViewCalendar20);
    expect(VIEW_ICONS.timeline).toBe(icons.IconViewTimeline20);
    expect(VIEW_ICONS.form).toBe(icons.IconForm20);
  });

  // Notion's Form tab and Add view tile draw `form` (81-scratch-form.png, r9-addview-menu.png);
  // the "/" Form entry draws inlineBlockDouble (research/28:43).
  it('gives the Form tab a page-and-pencil glyph, apart from the "/" Form entry', () => {
    expect(icons.IconForm20).not.toBe(icons.IconViewForm20);
  });
});
