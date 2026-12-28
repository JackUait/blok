import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { watchLayers } from '../../../../../src/components/utils/open-layers';
import { PopoverMobile } from '../../../../../src/components/utils/popover/popover-mobile';
import { sheetOver } from '../../../../../src/components/utils/popover/popover-sheet';
import type { LayerChangedPayload } from '../../../../../types/events/editor-events';

const row = (name: string): { name: string; title: string; onActivate: () => void } => ({ name, title: name, onActivate: () => undefined });
const nested = { name: 'turn', title: 'Turn into', children: { items: [{ name: 'deep', title: 'Deep', children: { items: [row('leaf')] } }, row('text')] } };

describe('a sheet tells that it is open', () => {
  let anchor: HTMLButtonElement;
  let told: LayerChangedPayload[];
  let stop: () => void;
  const states = (): boolean[] => told.map(({ open }) => open);

  beforeEach(() => {
    const root = document.createElement('div');

    root.setAttribute('data-blok-editor', '');
    anchor = document.createElement('button');
    root.append(anchor);
    document.body.append(root);
    told = [];
    stop = watchLayers(() => root, (layer) => told.push(layer));
    anchor.focus();
  });

  afterEach(() => {
    stop();
    document.body.replaceChildren();
  });

  describe('the menu of a block', () => {
    const open = (): PopoverMobile => {
      const menu = new PopoverMobile({ items: [nested, row('delete')] });

      document.body.append(menu.getElement());
      menu.show();

      return menu;
    };
    const press = (menu: PopoverMobile, name: string): void => menu.getElement().querySelector<HTMLElement>(`[data-blok-item-name="${name}"]`)?.click();

    it('once when it opens and once when it closes', () => {
      const menu = open();

      menu.hide();
      menu.hide();
      menu.destroy();

      expect(told[0]).toMatchObject({ kind: 'sheet', coversWindow: false });
      expect(states()).toEqual([true, false]);
    });

    it('close() closes it and gives the focus back, as its Close does', () => {
      const menu = open();

      expect(document.activeElement).not.toBe(anchor);
      expect(told[0].close()).toBe(true);
      expect(document.activeElement).toBe(anchor);
      menu.destroy();
      expect(states()).toEqual([true, false]);
    });

    it('when it is thrown away open', () => {
      open().destroy();

      expect(states()).toEqual([true, false]);
    });

    it('each page is a step of its own, and close() goes one page back', () => {
      const menu = open();

      press(menu, 'turn');
      press(menu, 'deep');
      expect(states()).toEqual([true, true, true]);

      expect(told[2].close()).toBe(true);
      expect(menu.getElement().querySelector('[data-blok-item-name="deep"]')).not.toBeNull();
      expect(told[3]).toMatchObject({ id: told[2].id, open: false });

      expect(told[1].close()).toBe(true);
      expect(menu.getElement().querySelector('[data-blok-item-name="delete"]')).not.toBeNull();
      menu.destroy();
      expect(told.map(({ id }) => id).slice(-1)).toEqual([told[0].id]);
    });

    it('Close on a page ends the page first, then the menu', () => {
      const menu = open();

      press(menu, 'turn');
      menu.hide();
      menu.destroy();

      expect(told.map(({ id, open: isOpen }) => [id, isOpen])).toEqual([[told[0].id, true], [told[1].id, true], [told[1].id, false], [told[0].id, false]]);
    });
  });

  describe('a menu of a database', () => {
    const head = { title: 'Sort', close: 'Close' };

    it('and its submenu is a page over it, that close() leaves', async () => {
      const sheet = sheetOver(anchor, { items: [nested, row('delete')], messages: { back: 'Back' } }, head);

      sheet.show();
      sheet.getElement().querySelector<HTMLElement>('[data-blok-item-name="turn"]')?.click();
      expect(states()).toEqual([true, true]);

      expect(told[1].close()).toBe(true);
      expect(states()).toEqual([true, true, false]);
      expect(told[0].close()).toBe(true);
      await Promise.resolve();
      sheet.destroy();
      expect(told.map(({ id }) => id)).toEqual([told[0].id, told[1].id, told[1].id, told[0].id]);
    });

    it('that closes with its submenu open ends the submenu first', async () => {
      const sheet = sheetOver(anchor, { items: [nested], messages: { back: 'Back' } }, head);

      sheet.show();
      sheet.getElement().querySelector<HTMLElement>('[data-blok-item-name="turn"]')?.click();
      sheet.hide();
      await Promise.resolve();
      sheet.destroy();

      expect(told.map(({ id }) => id)).toEqual([told[0].id, told[1].id, told[1].id, told[0].id]);
    });

    it('that changes its own page counts the pages it is told of', () => {
      const went: string[] = [];
      const sheet = sheetOver(anchor, { items: [row('one')] }, head);
      const back = (label: string): { label: string; onClick: () => void } => ({
        label,
        onClick: () => {
          went.push(label);
          sheet.setHead(label === 'two' ? { ...head, back: back('one') } : head);
        },
      });

      sheet.show();
      sheet.setHead({ ...head, back: back('one') });
      sheet.setHead({ ...head, title: 'Renamed', back: back('one') });
      expect(states()).toEqual([true, true]);
      sheet.setHead({ ...head, back: back('two'), depth: 2 });
      expect(states()).toEqual([true, true, true]);

      expect(told[2].close()).toBe(true);
      expect(told[1].close()).toBe(true);
      expect(went).toEqual(['two', 'one']);
      expect(states()).toEqual([true, true, true, false, false]);
      sheet.destroy();
    });
  });
});
