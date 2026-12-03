import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableScrollThumb } from '../../../../src/tools/table/table-scroll-thumb';

interface Box {
  /** Wrapper padding box width and its inline paddings. */
  wrapper: { clientWidth: number; paddingLeft: number; paddingRight: number };
  /** Scroller border box, from the wrapper's padding edge, and its inline paddings. */
  scroller: { offsetLeft: number; offsetWidth: number; paddingLeft: number; paddingRight: number };
  /** The grid's end margin: tables.css trims the scroll range with a negative one. */
  grid: { marginLeft?: number; marginRight?: number };
  scroll: { clientWidth: number; scrollWidth: number };
}

const px = (value: number): string => `${value}px`;

/** jsdom lays nothing out, so the boxes are stubbed. Paddings and margins are real inline styles. */
const mount = (box: Box, dir: 'ltr' | 'rtl' = 'ltr'): { wrapper: HTMLElement; scroller: HTMLElement; thumb: TableScrollThumb } => {
  const wrapper = document.createElement('div');
  const scroller = document.createElement('div');
  const grid = document.createElement('table');

  wrapper.dir = dir;
  wrapper.style.paddingLeft = px(box.wrapper.paddingLeft);
  wrapper.style.paddingRight = px(box.wrapper.paddingRight);
  scroller.style.paddingLeft = px(box.scroller.paddingLeft);
  scroller.style.paddingRight = px(box.scroller.paddingRight);
  grid.style.marginLeft = px(box.grid.marginLeft ?? 0);
  grid.style.marginRight = px(box.grid.marginRight ?? 0);
  Object.defineProperty(wrapper, 'clientWidth', { configurable: true, get: () => box.wrapper.clientWidth });
  Object.defineProperty(scroller, 'offsetLeft', { configurable: true, get: () => box.scroller.offsetLeft });
  Object.defineProperty(scroller, 'offsetWidth', { configurable: true, get: () => box.scroller.offsetWidth });
  Object.defineProperty(scroller, 'clientWidth', { configurable: true, get: () => box.scroll.clientWidth });
  Object.defineProperty(scroller, 'scrollWidth', { configurable: true, get: () => box.scroll.scrollWidth });
  scroller.append(grid);
  wrapper.append(scroller, document.createElement('div'));
  document.body.append(wrapper);

  const thumb = new TableScrollThumb();

  thumb.init(wrapper, scroller);

  return { wrapper, scroller, thumb };
};

const railOf = (wrapper: HTMLElement): HTMLElement => {
  const rail = wrapper.querySelector<HTMLElement>('[data-blok-table-thumb-rail]');

  if (rail === null) {
    throw new Error('no rail');
  }

  return rail;
};

/** A top-level table on a 1512px page: text column 720 at x=424, the scroller spans the page. */
const PAGE: Box = {
  wrapper: { clientWidth: 720, paddingLeft: 0, paddingRight: 20 },
  scroller: { offsetLeft: -424, offsetWidth: 1512, paddingLeft: 424, paddingRight: 388 },
  grid: { marginRight: -356 },
  scroll: { clientWidth: 1512, scrollWidth: 2557 },
};

describe('TableScrollThumb', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('puts a rail right under the scroller, with a sideways thumb in it', () => {
    const { wrapper, scroller } = mount(PAGE);
    const rail = railOf(wrapper);

    expect(scroller.nextElementSibling).toBe(rail);
    expect(rail.querySelector('[data-blok-scroll-thumb="x"]')).not.toBeNull();
  });

  it('marks the rail as chrome: showing or moving it is not an edit, and readers skip it', () => {
    const { wrapper } = mount(PAGE);
    const rail = railOf(wrapper);

    expect(rail).toHaveAttribute('data-blok-mutation-free', 'true');
    expect(rail).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the rail only while the table is wider than its scroller', () => {
    const box: Box = { ...PAGE, scroll: { clientWidth: 1512, scrollWidth: 1512 } };
    const { wrapper, thumb } = mount(box);

    expect(railOf(wrapper).hidden).toBe(true);

    box.scroll.scrollWidth = 2557;
    thumb.update();

    expect(railOf(wrapper).hidden).toBe(false);
  });

  describe('the rail runs from where the table starts to where it ends at the end of the scroll', () => {
    it('on the page: it starts on the text column and ends 32px before the page edge', () => {
      const { wrapper } = mount(PAGE);
      const rail = railOf(wrapper);

      // Content box is 0…700. The table's end at full scroll is 1512 - 424 - 32 = 1056.
      expect(rail.style.marginInlineStart).toBe('0px');
      expect(rail.style.marginInlineEnd).toBe('-356px');
    });

    it('inside another block: it spans the table, which ends with the scroller', () => {
      const { wrapper } = mount({
        wrapper: { clientWidth: 720, paddingLeft: 0, paddingRight: 20 },
        scroller: { offsetLeft: 0, offsetWidth: 708, paddingLeft: 0, paddingRight: 8 },
        grid: { marginRight: 0 },
        scroll: { clientWidth: 708, scrollWidth: 1400 },
      });
      const rail = railOf(wrapper);

      expect(rail.style.marginInlineStart).toBe('0px');
      expect(rail.style.marginInlineEnd).toBe('0px');
    });

    it('right to left: the same, mirrored', () => {
      const { wrapper } = mount({
        wrapper: { clientWidth: 720, paddingLeft: 20, paddingRight: 0 },
        // Mirror of PAGE: the scroller's right edge is 424px past the wrapper's right edge.
        scroller: { offsetLeft: -368, offsetWidth: 1512, paddingLeft: 388, paddingRight: 424 },
        grid: { marginLeft: -356 },
        scroll: { clientWidth: 1512, scrollWidth: 2557 },
      }, 'rtl');
      const rail = railOf(wrapper);

      expect(rail.style.marginInlineStart).toBe('0px');
      expect(rail.style.marginInlineEnd).toBe('-356px');
    });

    it('measures again on update, as after a resize', () => {
      const box: Box = structuredClone(PAGE);
      const { wrapper, scroller, thumb } = mount(box);

      // A narrower page: 200px less room at the end.
      box.scroller.offsetWidth = 1312;
      scroller.style.setProperty('padding-right', '188px');
      wrapper.querySelector<HTMLElement>('table')?.style.setProperty('margin-right', '-156px');
      thumb.update();

      expect(railOf(wrapper).style.marginInlineEnd).toBe('-156px');
    });
  });

  it('tells the table when the rail comes or goes: the add-row bar sits below it', () => {
    const box: Box = structuredClone(PAGE);
    const wrapper = document.createElement('div');
    const scroller = document.createElement('div');
    const onToggle = vi.fn();

    Object.defineProperty(scroller, 'clientWidth', { configurable: true, get: () => box.scroll.clientWidth });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, get: () => box.scroll.scrollWidth });
    scroller.append(document.createElement('table'));
    wrapper.append(scroller);
    document.body.append(wrapper);

    const thumb = new TableScrollThumb();

    thumb.init(wrapper, scroller, onToggle);

    // Shown from the start.
    expect(onToggle).toHaveBeenCalledTimes(1);

    thumb.update();

    expect(onToggle).toHaveBeenCalledTimes(1);

    box.scroll.scrollWidth = box.scroll.clientWidth;
    thumb.update();

    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('destroy takes the rail away', () => {
    const { wrapper, thumb } = mount(PAGE);

    thumb.destroy();

    expect(wrapper.querySelector('[data-blok-table-thumb-rail]')).toBeNull();
  });
});

describe('TableScrollThumb under the add-row bar', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const init = (options?: { underAddRow: boolean }): HTMLElement => {
    const wrapper = document.createElement('div');
    const scroller = document.createElement('div');

    scroller.append(document.createElement('table'));
    wrapper.append(scroller);
    document.body.append(wrapper);
    new TableScrollThumb().init(wrapper, scroller, undefined, options);

    return railOf(wrapper);
  };

  it('marks its rail to sit under the add-row bar in an editable table', () => {
    expect(init({ underAddRow: true }).getAttribute('data-blok-table-thumb-rail')).toBe('under-add-row');
  });

  it('leaves the rail right under the grid when the table has no add-row bar', () => {
    expect(init().getAttribute('data-blok-table-thumb-rail')).toBe('');
  });
});
