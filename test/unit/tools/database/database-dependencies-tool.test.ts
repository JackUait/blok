import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData, PropertyDefinition } from '../../../../src/tools/database/types';
import type { DatabaseTool } from '../../../../src/tools/database';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

vi.mock('../../../../src/components/utils/popover', async (importOriginal) => {
  const real = await importOriginal<{ PopoverDesktop: abstract new (...args: never[]) => unknown }>();
  const { stubMissingMethods } = await import('../../helpers/stub-missing-methods');

  class MockPopoverDesktop {
    show(): void {}

    hide(): void {}

    destroy(): void {}

    on(): void {}

    off(): void {}

    getElement(): HTMLElement {
      return document.createElement('div');
    }
  }

  stubMissingMethods(MockPopoverDesktop, real.PopoverDesktop);

  return { PopoverDesktop: MockPopoverDesktop, PopoverMobile: MockPopoverDesktop, PopoverItemType: { Default: 'default', Separator: 'separator', Html: 'html' } };
});

const pair = (shift?: 'overlap' | 'maintain' | 'none'): PropertyDefinition[] => [
  { id: 'title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'date', name: 'When', type: 'date', position: 'a1' },
  {
    id: 'blockedBy', name: 'Blocked by', type: 'relation', position: 'a2',
    relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blocking', role: 'blockedBy' },
    ...(shift !== undefined ? { dependency: { shift } } : {}),
  },
  { id: 'blocking', name: 'Blocking', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blockedBy', role: 'blocking' } },
];

const data = (schema: PropertyDefinition[]): DatabaseData => ({
  schema,
  views: [{ id: 'v', name: 'Timeline', type: 'timeline', position: 'a0', sorts: [], filters: [], visibleProperties: [], timelineBy: 'date', timelineZoom: 'week' }],
  activeViewId: 'v',
});

const chain = (): ReturnType<typeof makeDoc> => makeDoc([
  { id: 'db', name: 'database', parentId: null, data: {} },
  rowSeed('a', 'db', { properties: { title: 'Design', date: '2026-10-05/2026-10-07', blocking: [{ id: 'b' }] }, position: 'a0' }),
  rowSeed('b', 'db', { properties: { title: 'Build', date: '2026-10-08/2026-10-09', blockedBy: [{ id: 'a' }] }, position: 'a1' }),
  rowSeed('c', 'db', { properties: { title: 'Ship', date: '2026-10-12/2026-10-13' }, position: 'a2' }),
]);

const bar = (el: HTMLElement, rowId: string): HTMLElement | null =>
  el.querySelector<HTMLElement>(`[data-blok-database-timeline-bar][data-row-id="${rowId}"]`);

describe('DatabaseTool — dependencies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-09T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('turns dependencies on with a "Blocked by" / "Blocking" pair', () => {
    const doc = makeDoc([{ id: 'db', name: 'database', parentId: null, data: {} }]);
    const { tool } = buildDatabase(doc, 'db', data(pair().slice(0, 2)));

    tool.setDependenciesEnabled(true);

    const schema = tool.save(document.createElement('div')).schema;
    const blockedBy = schema.find((p) => p.relation?.role === 'blockedBy');
    const blocking = schema.find((p) => p.relation?.role === 'blocking');

    expect(blockedBy?.relation).toMatchObject({ targetDatabaseId: 'db', twoWay: true, syncedPropertyId: blocking?.id });
    expect(blocking?.relation).toMatchObject({ targetDatabaseId: 'db', twoWay: true, syncedPropertyId: blockedBy?.id });
  });

  it('draws an arrow from each blocking item to the item it blocks', () => {
    const { el } = buildDatabase(chain(), 'db', data(pair()));
    const arrows = [...el.querySelectorAll('[data-blok-database-timeline-arrow]')].map((a) => `${a.getAttribute('data-from')}>${a.getAttribute('data-to')}`);

    expect(arrows).toEqual(['a>b']);
  });

  // The hover rule keys on this mark, not on `svg`: a tag after :hover restyles every icon under any hovered element.
  it('marks the link handle\'s glyph', () => {
    const { el } = buildDatabase(chain(), 'db', data(pair()));
    const glyph = bar(el, 'b')?.querySelector('[data-blok-database-timeline-link-handle] > svg');

    expect(glyph).toHaveAttribute('data-blok-database-timeline-link-glyph', '');
  });

  it('drawing from a bar\'s link handle to another bar makes it blocked, both sides in one step', () => {
    const doc = chain();
    const { el } = buildDatabase(doc, 'db', data(pair()));
    const handle = bar(el, 'b')?.querySelector<HTMLElement>('[data-blok-database-timeline-link-handle]');
    const target = bar(el, 'c');

    expect(handle).not.toBeNull();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });
    handle?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 40 }));
    doc.transact.mockClear();
    // Notion's live curve snaps to the start of the bar under the pointer and ends in an arrowhead (dnd lab).
    expect(document.querySelector('[data-blok-database-timeline-link-preview] path')?.getAttribute('d')).toMatch(/^M .* C .* 0 0$/);
    expect(document.querySelector('[data-blok-database-timeline-link-preview] [data-arrow]')?.getAttribute('d')).toMatch(/^M .* L 0 0 L .*$/);
    // Notion marks the target's days in the header.
    expect(el.querySelector('[data-blok-database-timeline-range]')).not.toBeNull();
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 40 }));

    expect(doc.row('c').properties.blockedBy).toEqual([{ id: 'b' }]);
    expect(doc.row('b').properties.blocking).toEqual([{ id: 'c' }]);
    expect(document.querySelector('[data-blok-database-timeline-link-preview]')).toBeNull();
    expect(doc.transact).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  /** Draws from one bar's link handle and lets go on another bar. */
  const drawLink = (el: HTMLElement, from: string, to: string): void => {
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => bar(el, to) });
    bar(el, from)?.querySelector('[data-blok-database-timeline-link-handle]')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 40 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 40 }));
    Reflect.deleteProperty(document, 'elementFromPoint');
  };
  const dialog = (): HTMLElement | null => document.querySelector('[data-blok-database-confirm-dialog]');
  const heldArrow = (): Element | null => document.querySelector('[data-blok-database-timeline-link-preview]');
  const roles = (tool: DatabaseTool): Array<string | undefined> =>
    tool.save(document.createElement('div')).schema.flatMap((p) => p.relation?.role ?? []);
  const settled = (): Promise<void> => new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

  describe('the first link, with dependencies off', () => {
    it('opens the "Turn on dependencies" dialog on release and saves nothing', async () => {
      const doc = chain();
      const { el, tool } = buildDatabase(doc, 'db', data(pair().slice(0, 2)));
      const before = JSON.stringify([tool.save(document.createElement('div')), doc.row('b'), doc.row('c')]);

      doc.transact.mockClear();
      drawLink(el, 'b', 'c');
      await settled();

      expect(dialog()).toHaveAttribute('role', 'dialog');
      expect(document.querySelector('[data-blok-database-confirm-action="confirm"]')).toHaveTextContent('tools.database.settingsDependenciesOn');
      expect(doc.transact).not.toHaveBeenCalled();
      expect(JSON.stringify([tool.save(document.createElement('div')), doc.row('b'), doc.row('c')])).toBe(before);
    });

    it('keeps the arrow, the target fill and the header days on screen while it asks', async () => {
      const { el } = buildDatabase(chain(), 'db', data(pair().slice(0, 2)));

      drawLink(el, 'b', 'c');
      await settled();

      expect(heldArrow()).not.toBeNull();
      expect(bar(el, 'c')).toHaveAttribute('data-link-target');
      expect(el.querySelector('[data-blok-database-timeline-range]')).not.toBeNull();
    });

    it('keeps the arrow on the bars when the page scrolls behind the dialog, and lets go of the scroll after', async () => {
      const { el } = buildDatabase(chain(), 'db', data(pair().slice(0, 2)));
      const top = { value: 100 };

      drawLink(el, 'b', 'c');
      await settled();
      const target = bar(el, 'c');
      const arrow = heldArrow();

      if (target === null || arrow === null) throw new Error('no held arrow');
      const box = vi.spyOn(target, 'getBoundingClientRect').mockImplementation(() => new DOMRect(50, top.value, 40, 20));

      document.dispatchEvent(new Event('scroll'));
      expect(arrow.firstElementChild?.getAttribute('d')).toMatch(/50 110$/);
      top.value = 40;
      document.dispatchEvent(new Event('scroll'));
      expect(arrow.firstElementChild?.getAttribute('d')).toMatch(/50 50$/);

      document.querySelector<HTMLElement>('[data-blok-database-confirm-close]')?.click();
      await settled();
      box.mockClear();
      document.dispatchEvent(new Event('scroll'));
      expect(box).not.toHaveBeenCalled();
    });

    it.each([
      ['the close button', () => document.querySelector<HTMLElement>('[data-blok-database-confirm-close]')?.click()],
      ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
      ['a press outside', () => document.querySelector('[data-blok-database-confirm]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))],
    ])('%s saves nothing, clears the arrow, and the next link asks again', async (_name, dismiss) => {
      const doc = chain();
      const { el, tool } = buildDatabase(doc, 'db', data(pair().slice(0, 2)));

      doc.transact.mockClear();
      drawLink(el, 'b', 'c');
      await settled();
      dismiss();
      await settled();

      expect(dialog()).toBeNull();
      expect(heldArrow()).toBeNull();
      expect(bar(el, 'c')).not.toHaveAttribute('data-link-target');
      expect(el.querySelector('[data-blok-database-timeline-range]')).toBeNull();
      expect(doc.transact).not.toHaveBeenCalled();
      expect(roles(tool)).toEqual([]);

      drawLink(el, 'b', 'c');
      await settled();
      expect(dialog()).not.toBeNull();
    });

    // Notion turns the setting on and drops the arrow that asked; the next one is kept.
    it('confirming turns dependencies on in one undo step, without the arrow that asked', async () => {
      const doc = chain();
      const { el, tool } = buildDatabase(doc, 'db', data(pair().slice(0, 2)));

      doc.transact.mockClear();
      drawLink(el, 'b', 'c');
      await settled();
      document.querySelector<HTMLElement>('[data-blok-database-confirm-action="confirm"]')?.click();
      await settled();

      const schema = tool.save(document.createElement('div')).schema;
      const blockedBy = schema.find((p) => p.relation?.role === 'blockedBy');

      expect(roles(tool)).toEqual(['blockedBy', 'blocking']);
      expect(blockedBy?.dependency).toEqual({ shift: 'overlap', avoidWeekends: true });
      expect(doc.transact.mock.calls.length).toBeGreaterThan(0);
      expect(doc.row('c').properties[blockedBy?.id ?? ''] ?? []).toEqual([]);
      expect(el.querySelectorAll('[data-blok-database-timeline-arrow]')).toHaveLength(0);
      expect(heldArrow()).toBeNull();

      drawLink(el, 'b', 'c');
      await settled();
      expect(dialog()).toBeNull();
      expect(doc.row('c').properties[blockedBy?.id ?? '']).toEqual([{ id: 'b' }]);
    });

    it('saves the date shifting and weekend choices made in the dialog', async () => {
      const { el, tool } = buildDatabase(chain(), 'db', data(pair().slice(0, 2)));

      drawLink(el, 'b', 'c');
      await settled();
      document.querySelectorAll<HTMLElement>('[data-blok-database-confirm-choice]')[1]?.click();
      document.querySelector<HTMLElement>('[role="switch"]')?.click();
      document.querySelector<HTMLElement>('[data-blok-database-confirm-action="confirm"]')?.click();
      await settled();

      const blockedBy = tool.save(document.createElement('div')).schema.find((p) => p.relation?.role === 'blockedBy');

      expect(blockedBy?.dependency).toEqual({ shift: 'maintain', avoidWeekends: false });
    });

    it('goes away with the database', async () => {
      const { el, tool } = buildDatabase(chain(), 'db', data(pair().slice(0, 2)));

      drawLink(el, 'b', 'c');
      await settled();
      tool.destroy();
      await settled();

      expect(dialog()).toBeNull();
    });

    it('leaves a pair that appeared meanwhile as it is', async () => {
      const { el, tool } = buildDatabase(chain(), 'db', data(pair().slice(0, 2)));

      drawLink(el, 'b', 'c');
      await settled();
      tool.setDependenciesEnabled(true);
      document.querySelector<HTMLElement>('[data-blok-database-confirm-action="confirm"]')?.click();
      await settled();

      const schema = tool.save(document.createElement('div')).schema;

      expect(roles(tool)).toEqual(['blockedBy', 'blocking']);
      expect(schema.find((p) => p.relation?.role === 'blockedBy')?.dependency).toBeUndefined();
    });

    it('a locked database offers no link handle: nothing could be turned on', () => {
      const [title, date] = pair();
      const { el } = buildDatabase(chain(), 'db', data([{ ...title, databaseLocked: true }, date]));

      expect(bar(el, 'b')).not.toBeNull();
      expect(bar(el, 'b')?.querySelector('[data-blok-database-timeline-link-handle]')).toBeNull();
    });
  });

  // Saved before roles existed, or by an agent: a view that draws arrows from a relation already has links.
  it.each([
    ['this view', true],
    ['another view', false],
  ])('does not ask when %s already draws arrows from a relation', async (_name, own) => {
    const doc = chain();
    const seed = data([...pair().slice(0, 2), { id: 'after', name: 'After', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db' } }]);
    const [view] = seed.views;
    const views = own ? [{ ...view, arrowsBy: 'after' }] : [view, { ...view, id: 'v2', position: 'a1', arrowsBy: 'after' }];
    const { el, tool } = buildDatabase(doc, 'db', { ...seed, views });

    drawLink(el, 'b', 'c');
    await settled();

    const blockedBy = own ? 'after' : tool.save(document.createElement('div')).schema.find((p) => p.relation?.role === 'blockedBy')?.id ?? '';

    expect(dialog()).toBeNull();
    expect(doc.row('c').properties[blockedBy]).toEqual([{ id: 'b' }]);
  });

  it('moving a blocker shifts what it blocks in the same undo step', () => {
    const doc = chain();
    const { tool } = buildDatabase(doc, 'db', data(pair('maintain')));

    doc.transact.mockClear();
    (tool as unknown as { writeTimelineDates: (r: string, w: { start?: string }, s: string, e: undefined) => void })
      .writeTimelineDates('a', { start: '2026-10-05/2026-10-08' }, 'date', undefined);

    expect(doc.transact).toHaveBeenCalledTimes(1);
    expect(doc.row('a').properties.date).toBe('2026-10-05/2026-10-08');
    expect(doc.row('b').properties.date).toBe('2026-10-09/2026-10-10');
  });

  it('does not shift with the default rule', () => {
    const doc = chain();
    const { tool } = buildDatabase(doc, 'db', data(pair()));

    (tool as unknown as { writeTimelineDates: (r: string, w: { start?: string }, s: string, e: undefined) => void })
      .writeTimelineDates('a', { start: '2026-10-05/2026-10-08' }, 'date', undefined);

    expect(doc.row('b').properties.date).toBe('2026-10-08/2026-10-09');
  });
});
