import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchLayers } from '../../../../src/components/utils/open-layers';
import { DatabaseCardDrawer, type CardDrawerOptions } from '../../../../src/tools/database/database-card-drawer';
import type { DatabaseRow } from '../../../../src/tools/database/types';
import { openLightbox } from '../../../../src/tools/image/ui';
import { TableFullscreen } from '../../../../src/tools/table/table-fullscreen';
import { attachControls } from '../../../../src/tools/video/controls';
import type { LayerChangedPayload } from '../../../../types/events/editor-events';

describe('what shows a block large is a layer', () => {
  let root: HTMLElement;
  let told: LayerChangedPayload[];
  let stop: () => void;
  const cleanups: Array<() => void> = [];
  const steps = (): boolean[] => told.map(({ open }) => open);
  const windowIs = (phone: boolean): void => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('innerWidth', phone ? 390 : 1200);
  };

  beforeEach(() => {
    root = document.createElement('div');
    root.setAttribute('data-blok-editor', '');
    document.body.append(root);
    told = [];
    stop = watchLayers(() => root, (layer) => told.push(layer));
  });

  afterEach(() => {
    cleanups.splice(0).forEach((clean) => clean());
    stop();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('a picture', () => {
    const origin = document.createElement('img');

    root.append(origin);
    openLightbox({ url: 'https://example.com/a.png', origin });

    expect(told[0]).toMatchObject({ kind: 'preview', coversWindow: true, open: true });
    expect(told[0].close()).toBe(true);
    expect(steps()).toEqual([true, false]);
    expect(document.querySelector('.blok-image-lightbox')).toBeNull();
  });

  it('a picture that is closed by a key, once', () => {
    openLightbox({ url: 'https://example.com/a.png' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(steps()).toEqual([true, false]);
  });

  const openVideo = (): ReturnType<typeof attachControls> => {
    const [slot, figure, video] = [document.createElement('div'), document.createElement('div'), document.createElement('video')];

    figure.append(video);
    slot.append(figure);
    root.append(slot);
    const controls = attachControls({ video, figure });

    figure.append(controls.element);
    controls.setTheater(true);

    return controls;
  };

  it('a video', () => {
    const { destroy } = openVideo();

    cleanups.push(destroy);
    expect(told[0]).toMatchObject({ kind: 'preview', coversWindow: true, open: true });
    expect(told[0].close()).toBe(true);
    expect(root.querySelector('[data-theater="true"]')).toBeNull();
    expect(steps()).toEqual([true, false]);
  });

  it('a video whose block goes away while it is large', () => {
    openVideo().destroy();

    expect(steps()).toEqual([true, false]);
  });

  const openTable = (setSize = vi.fn()): TableFullscreen => {
    const [holder, scroll] = [document.createElement('div'), document.createElement('div')];

    scroll.setAttribute('data-blok-table-scroll', '');
    scroll.append(document.createElement('div'));
    holder.append(scroll);
    root.append(holder);
    // jsdom has no Web Animations API.
    Object.defineProperty(holder, 'getAnimations', { value: () => [] });
    const table = new TableFullscreen({
      getHost: () => holder, getTitle: () => 'Budget', getSize: () => ({ rows: 2, cols: 3 }), getMinSize: () => ({ rows: 1, cols: 1 }),
      setSize, isReadOnly: () => false, onRelayout: vi.fn(), t: (key) => key,
    });

    holder.append(table.button, table.header);
    table.open();
    cleanups.push(() => table.destroy());

    return table;
  };

  it('a table', () => {
    const table = openTable();

    expect(told[0]).toMatchObject({ kind: 'dialog', coversWindow: true, open: true });
    expect(told[0].close()).toBe(true);
    expect(table.isOpen).toBe(false);
    expect(steps()).toEqual([true, false]);
  });

  it('a table takes the size that was typed, as its own button does', () => {
    const setSize = vi.fn();
    const table = openTable(setSize);
    const size = Array.from(table.header.querySelectorAll('button')).find((button) => button.textContent.includes('3 × 2'));

    size?.click();
    const rows = Array.from(table.header.querySelectorAll('input')).at(-1);

    if (rows === undefined) {
      throw new Error('no field');
    }
    rows.value = '5';
    told[0].close();

    expect(setSize).toHaveBeenCalledTimes(1);
  });

  const ROW: DatabaseRow = { id: 'row-1', position: 'a0', properties: { 'prop-title': 'Runner bean' } };
  const openRow = (mode: 'side' | 'center' | 'full', options: Partial<CardDrawerOptions> = {}): { drawer: DatabaseCardDrawer; onClose: ReturnType<typeof vi.fn> } => {
    const wrapper = document.createElement('div');
    const onClose = vi.fn();

    root.append(wrapper);
    const drawer = new DatabaseCardDrawer({
      wrapper, readOnly: false, titlePropertyId: 'prop-title', schema: [], onTitleChange: vi.fn(), onDescriptionChange: vi.fn(), onClose, ...options,
    });

    drawer.open(ROW, mode);
    cleanups.push(() => drawer.destroy());

    return { drawer, onClose };
  };

  it('a row over the whole window of a phone', () => {
    windowIs(true);
    const { onClose } = openRow('side');

    expect(told[0]).toMatchObject({ kind: 'dialog', coversWindow: true, open: true });
    expect(told[0].close()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(steps()).toEqual([true, false]);
  });

  it('a row in the middle of a wide window is a card', () => {
    windowIs(false);
    openRow('center');

    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ kind: 'dialog', coversWindow: false });
  });

  it('a row beside the page is none, and neither is a row that opens as a page', () => {
    windowIs(false);
    openRow('side');
    windowIs(true);
    openRow('side', { phoneRowPage: 'page' });

    expect(told).toHaveLength(0);
  });

  it('a row in the middle that becomes a page is gone as a layer', () => {
    windowIs(false);
    const { drawer } = openRow('center');

    drawer.open(ROW, 'full');

    expect(steps()).toEqual([true, false]);
  });

  it('a row whose database goes away', () => {
    windowIs(true);
    openRow('side').drawer.destroy();

    expect(steps()).toEqual([true, false]);
  });
});
