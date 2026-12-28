import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { BlocksAPI } from '../../../../src/components/modules/api/blocks';
import { Paragraph } from '../../../../src/tools/paragraph';
import { TabsTool } from '../../../../src/tools/tabs';
import { TabTool } from '../../../../src/tools/tab';
import type { API, OutputBlockData, OutputData } from '../../../../types';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
  readOnly: { toggle: (state?: boolean) => Promise<boolean> };
  caret: { setToBlock: (id: string) => boolean };
  module: {
    yjsManager: { stopCapturing: () => void };
    blockManager: { getBlockById: (id: string) => { getToolbarAnchorElement: () => HTMLElement | undefined } | undefined };
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });
    await new Promise(resolve => {
      requestAnimationFrame(() => resolve(undefined));
    });
  }
};

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[], readOnly = false, locale?: string): Promise<TestEditor> => {
  const instance = new Blok({
    holder,
    readOnly,
    ...(locale === undefined ? {} : { i18n: { locale } }),
    tools: {
      paragraph: Paragraph,
      tabs: TabsTool,
      tab: TabTool,
    },
    data: { blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const doc = (): OutputBlockData[] => [
  { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: ['p1'] },
  { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
  { id: 't2', type: 'tab', data: { title: 'Don’t', icon: '🚫' }, parent: 'tabs', content: ['p2'] },
  { id: 'p2', type: 'paragraph', data: { text: 'two' }, parent: 't2' },
];

const pills = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));

const holderOf = (id: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (element === null) {
    throw new Error(`no holder for ${id}`);
  }

  return element;
};

const byType = (data: OutputData, type: string): OutputBlockData[] => data.blocks.filter(block => block.type === type);

beforeEach(() => {
  vi.clearAllMocks();
  holder = document.createElement('div');
  document.body.appendChild(holder);
});

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  holder?.remove();
  holder = undefined;
  vi.restoreAllMocks();
});

describe('tabs block', () => {
  it('seeds three empty tabs named Tab 1-3 when a user inserts it', async () => {
    const instance = await boot([{ id: 'p0', type: 'paragraph', data: { text: '' } }]);

    instance.blocks.insert('tabs');
    await settle();

    const saved = await instance.save();
    const tabs = byType(saved, 'tab');

    expect(byType(saved, 'tabs')).toHaveLength(1);
    expect(tabs.map(tab => tab.data.title)).toEqual(['Tab 1', 'Tab 2', 'Tab 3']);
    expect(tabs.every(tab => (tab.content ?? []).length === 0)).toBe(true);
    expect(pills().map(pill => pill.textContent)).toEqual(['Tab 1', 'Tab 2', 'Tab 3']);
  });

  it('does not seed tabs when loading a saved document', async () => {
    const instance = await boot(doc());
    const saved = await instance.save();

    expect(byType(saved, 'tab').map(tab => tab.data)).toEqual([{ title: 'Do' }, { title: 'Don’t', icon: '🚫' }]);
    expect(pills()).toHaveLength(2);
  });

  it('shows only the first tab on load and does not save which tab is open', async () => {
    const instance = await boot(doc());

    expect(holderOf('t1').classList.contains('hidden')).toBe(false);
    expect(holderOf('t2').classList.contains('hidden')).toBe(true);
    expect(pills()[0].getAttribute('aria-selected')).toBe('true');

    const saved = await instance.save();

    expect(byType(saved, 'tabs')[0].data).toEqual({});
  });

  it('switches the visible panel when a tab is clicked', async () => {
    await boot(doc());

    pills()[1].click();
    await settle();

    expect(holderOf('t1').classList.contains('hidden')).toBe(true);
    expect(holderOf('t2').classList.contains('hidden')).toBe(false);
    expect(pills()[1].getAttribute('aria-selected')).toBe('true');
    expect(pills()[0].getAttribute('aria-selected')).toBe('false');
  });

  it('lets a dragged block drop onto a tab pill, into the end of that tab', async () => {
    await boot(doc());

    expect(pills().map(pill => pill.getAttribute('data-blok-drop-into'))).toEqual(['t1', 't2']);
  });

  it('labels each tab with its icon and title', async () => {
    await boot(doc());

    expect(pills()[1].textContent).toBe('🚫Don’t');
    expect(pills()[1].getAttribute('aria-controls')).toBe(holderOf('t2').querySelector('[role="tabpanel"]')?.id);
  });

  it('adds a tab named after its position and opens it', async () => {
    const instance = await boot(doc());
    const add = document.querySelector<HTMLElement>('[data-blok-tabs-add]');

    add?.click();
    await settle();

    const saved = await instance.save();

    expect(byType(saved, 'tab').map(tab => tab.data.title)).toEqual(['Do', 'Don’t', 'Tab 3']);
    expect(pills()[2].getAttribute('aria-selected')).toBe('true');
  });

  it('opens a new tab with its title in edit mode, all selected', async () => {
    const instance = await boot(doc());

    document.querySelector<HTMLElement>('[data-blok-tabs-add]')?.click();
    await settle();

    const input = pills()[2].querySelector<HTMLInputElement>('[data-blok-tabs-rename-input]');

    expect(input).not.toBeNull();
    expect(input).toHaveFocus();
    expect(input?.value).toBe('Tab 3');
    expect([input?.selectionStart, input?.selectionEnd]).toEqual([0, 'Tab 3'.length]);

    if (input !== null && input !== undefined) {
      input.value = 'Notes';
    }
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();

    const saved = await instance.save();

    expect(byType(saved, 'tab').map(tab => tab.data.title)).toEqual(['Do', 'Don’t', 'Notes']);
  });

  it('renames a tab and saves the new title', async () => {
    const instance = await boot(doc());

    instance.blocks.getById('tabs')?.call('renameTab', { id: 't1', title: '  Rules  ' });
    await settle();

    const saved = await instance.save();

    expect(byType(saved, 'tab')[0].data.title).toBe('Rules');
    expect(pills()[0].textContent).toBe('Rules');
  });

  it('deletes a tab together with its content and opens a neighbour', async () => {
    const instance = await boot(doc());

    instance.blocks.getById('tabs')?.call('deleteTab', { id: 't1' });
    await settle();

    const saved = await instance.save();

    expect(saved.blocks.map(block => block.id)).toEqual(['tabs', 't2', 'p2']);
    expect(pills()).toHaveLength(1);
    expect(holderOf('t2').classList.contains('hidden')).toBe(false);
  });

  it('deletes the whole block, content included, when its last tab is deleted', async () => {
    const instance = await boot([{ id: 'p0', type: 'paragraph', data: { text: 'before' } }, ...doc()]);
    const tabs = instance.blocks.getById('tabs');

    tabs?.call('deleteTab', { id: 't1' });
    await settle();
    tabs?.call('deleteTab', { id: 't2' });
    await settle();

    const saved = await instance.save();

    expect(saved.blocks.map(block => block.id)).toEqual(['p0']);
    expect(pills()).toHaveLength(0);
  });

  it('brings the block back with its last tab when that delete is undone', async () => {
    const instance = await boot([
      { id: 'p0', type: 'paragraph', data: { text: 'before' } },
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Only' }, parent: 'tabs', content: ['p1'] },
      { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
    ]);

    instance.blocks.getById('tabs')?.call('deleteTab', { id: 't1' });
    await settle();
    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    const saved = await instance.save();

    expect(saved.blocks.map(block => block.id)).toEqual(['p0', 'tabs', 't1', 'p1']);
    expect(pills().map(pill => pill.textContent)).toEqual(['Only']);
  });

  it('offers Delete in the menu of the only tab', async () => {
    await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Only' }, parent: 'tabs', content: [] },
    ]);

    pills()[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();

    expect(document.querySelector('[role="menu"][aria-label="Tab options"]')?.textContent).toContain('Delete');
  });

  it('shows a placeholder in an empty tab and adds a block when it is clicked', async () => {
    const instance = await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Tab 1' }, parent: 'tabs' },
    ]);
    const placeholder = holderOf('t1').querySelector<HTMLElement>('[data-blok-tab-empty]');

    expect(placeholder?.classList.contains('hidden')).toBe(false);
    // Core's drag treats this zone as "drop as first child of the tab".
    expect(placeholder?.hasAttribute('data-blok-drop-into')).toBe(true);

    placeholder?.click();
    await settle();

    const saved = await instance.save();
    const paragraph = byType(saved, 'paragraph')[0];

    expect(paragraph?.parent).toBe('t1');
    expect(placeholder?.classList.contains('hidden')).toBe(true);
  });

  it('removes the whole new block with one undo', async () => {
    const instance = await boot([{ id: 'p0', type: 'paragraph', data: { text: 'keep' } }]);

    instance.blocks.insert('tabs');
    await settle();
    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    const saved = await instance.save();

    expect(saved.blocks.map(block => block.type)).toEqual(['paragraph']);
  });

  it('renders only tab children as tabs', async () => {
    await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 'rogue'] },
      { id: 't1', type: 'tab', data: { title: 'Real' }, parent: 'tabs' },
      { id: 'rogue', type: 'paragraph', data: { text: 'stray' }, parent: 'tabs' },
    ]);

    expect(pills().map(pill => pill.textContent)).toEqual(['Real']);
  });

  it('lets a reader switch tabs but not add or edit them', async () => {
    await boot(doc(), true);

    expect(document.querySelector('[data-blok-tabs-add]')).toBeNull();

    pills()[1].click();
    await settle();

    expect(holderOf('t2').classList.contains('hidden')).toBe(false);
  });

  it('reorders tabs and keeps each tab with its content', async () => {
    const instance = await boot(doc());

    instance.blocks.getById('tabs')?.call('moveTab', { id: 't2', before: 't1' });
    await settle();

    const saved = await instance.save();

    expect(saved.blocks.map(block => block.id)).toEqual(['tabs', 't2', 'p2', 't1', 'p1']);
    expect(pills().map(pill => pill.dataset.tabId)).toEqual(['t2', 't1']);
    expect(holderOf('t1').classList.contains('hidden')).toBe(false);
  });

  it('anchors the block toolbar on the tab strip, not on content in a hidden tab', async () => {
    const instance = await boot(doc());
    const anchor = instance.module.blockManager.getBlockById('tabs')?.getToolbarAnchorElement();

    expect(anchor?.closest('[data-blok-tabs-strip]') instanceof HTMLElement).toBe(true);
  });

  it('does not look through its blocks again for every block that changes', async () => {
    const instance = await boot(doc());
    const looked = vi.spyOn(BlocksAPI.prototype, 'getChildren');

    for (const text of ['a', 'b', 'c', 'd']) {
      // Not p1: an update makes a block anew, and a tab whose known block is gone does look again.
      await instance.blocks.update('p2', { text });
      await settle();
    }

    expect(looked.mock.calls.filter(([id]) => id === 't1')).toHaveLength(0);
  });

  it('shows the hint once the last block is gone, and hides it again when one comes back', async () => {
    const instance = await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: ['p1', 'p3'] },
      { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
      { id: 'p3', type: 'paragraph', data: { text: 'three' }, parent: 't1' },
    ]);
    const isHidden = (): boolean | undefined => holderOf('t1').querySelector('[data-blok-tab-empty]')?.classList.contains('hidden');

    await instance.blocks.delete(instance.blocks.getBlockIndex('p1'));
    await settle();
    expect(isHidden()).toBe(true);

    instance.blocks.setBlockParent('p3', null);
    await settle();
    expect(isHidden()).toBe(false);

    instance.blocks.setBlockParent('p3', 't1');
    await settle();
    expect(isHidden()).toBe(true);
  });

  it('marks the empty-tab hint as a stand-in for the first block', async () => {
    await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Empty' }, parent: 'tabs', content: [] },
    ]);

    expect(document.querySelector('[data-blok-tab-empty]')?.hasAttribute('data-blok-child-stand-in')).toBe(true);
  });

  it('opens a labelled tab menu from the context menu', async () => {
    await boot(doc());

    expect(pills()[0].getAttribute('aria-haspopup')).toBe('menu');
    pills()[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();

    const menu = document.querySelector('[role="menu"][aria-label="Tab options"]');


    expect(menu?.textContent).toContain('Rename');
    expect(menu?.textContent).toContain('Delete');
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1);
  });

  it.each([0, 1])('opens the tab menu, not a rename, on a double-click of tab %i', async (index) => {
    await boot(doc());

    const pill = pills()[index];

    pill.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    pill.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
    pill.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
    await settle();

    expect(document.querySelector('[data-blok-tabs-rename-input]')).toBeNull();
    expect(document.querySelectorAll('[role="menu"][aria-label="Tab options"]')).toHaveLength(1);
    expect(pills()[index].getAttribute('aria-expanded')).toBe('true');
  });

  it('puts the strip back in order when a reorder is undone', async () => {
    const instance = await boot(doc());

    instance.blocks.getById('tabs')?.call('moveTab', { id: 't2', before: 't1' });
    await settle();
    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    const saved = await instance.save();

    expect(byType(saved, 'tab').map(tab => tab.id)).toEqual(['t1', 't2']);
    expect(pills().map(pill => pill.getAttribute('data-tab-id'))).toEqual(['t1', 't2']);
  });

  it.each(['Enter', 'Escape'])('keeps focus on the tab after a keyboard rename ends with %s', async (key) => {
    await boot(doc());

    pills()[0].focus();
    pills()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    await settle();

    const input = document.querySelector<HTMLInputElement>('[data-blok-tabs-rename-input]');

    expect(input).not.toBeNull();
    input?.focus();
    if (input !== null) {
      input.value = 'Rules';
    }
    input?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle();

    expect(document.activeElement?.getAttribute('data-tab-id')).toBe('t1');
  });

  const renameInput = async (index: number): Promise<HTMLInputElement | null> => {
    pills()[index].focus();
    pills()[index].dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    await settle();

    return document.querySelector<HTMLInputElement>('[data-blok-tabs-rename-input]');
  };

  const pressOnPill = async (index: number, key: string): Promise<void> => {
    pills()[index].focus();
    pills()[index].dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle();
  };

  /** Two tabs with no blocks: only those can be removed from an emptied name. */
  const emptyTabs = (): OutputBlockData[] => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
    { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: [] },
    { id: 't2', type: 'tab', data: { title: 'Don’t' }, parent: 'tabs', content: [] },
  ];

  /** Rename the tab, clear its name, and press Backspace in the empty field. */
  const removeByEmptyName = async (index: number): Promise<void> => {
    const input = await renameInput(index);

    if (input === null) {
      throw new Error('no rename input');
    }
    input.value = '';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    await settle();
  };

  // Mac keyboards label Backspace "delete".
  it.each(['Delete', 'Backspace'])('keeps a focused tab on %s: only an emptied name removes a tab', async (key) => {
    const instance = await boot(emptyTabs());

    await pressOnPill(0, key);

    expect(byType(await instance.save(), 'tab').map(tab => tab.id)).toEqual(['t1', 't2']);
    expect(pills().map(pill => pill.getAttribute('data-tab-id'))).toEqual(['t1', 't2']);
  });

  it('removes an empty tab from its emptied name, then focuses the tab that opens', async () => {
    const instance = await boot(emptyTabs());

    await removeByEmptyName(0);

    expect(byType(await instance.save(), 'tab').map(tab => tab.id)).toEqual(['t2']);
    expect(pills().map(pill => pill.getAttribute('data-tab-id'))).toEqual(['t2']);
    expect(pills()[0].getAttribute('aria-selected')).toBe('true');
    expect(pills()[0]).toHaveFocus();
  });

  describe('while the deleted tab folds away', () => {
    const animations: Array<{ target: Element; frames: Keyframe[]; animation: Animation }> = [];

    beforeEach(() => {
      animations.length = 0;
      // A browser runs the fold, so the block is removed later, not at once.
      Object.assign(HTMLElement.prototype, {
        animate(this: HTMLElement, frames: Keyframe[]): Animation {
          const animation = { cancel: vi.fn(), finish: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;

          animations.push({ target: this, frames, animation });

          return animation;
        },
        getAnimations: (): Animation[] => [],
      });
    });

    afterEach(() => {
      delete (HTMLElement.prototype as Partial<{ animate: unknown }>).animate;
      delete (HTMLElement.prototype as Partial<{ getAnimations: unknown }>).getAnimations;
    });

    it('hides the deleted tab\'s panel at once, so two panels never stack', async () => {
      await boot(emptyTabs());
      await removeByEmptyName(0);

      expect(holderOf('t1').classList.contains('hidden')).toBe(true);
      expect(holderOf('t2').classList.contains('hidden')).toBe(false);
    });

    it('does not blur the opened tab\'s blocks in', async () => {
      await boot(emptyTabs());
      await removeByEmptyName(0);

      expect(animations.filter(call => call.frames.some(frame => String(frame.filter ?? '').includes('blur')))).toEqual([]);
    });

    it('shows no keyboard focus ring on the tab that takes focus', async () => {
      await boot(emptyTabs());
      await removeByEmptyName(0);

      expect(pills().find(pill => pill.getAttribute('data-tab-id') === 't2')).toHaveFocus();
      expect(document.documentElement.getAttribute('data-blok-modality')).toBe('pointer');
    });
  });

  // The block is deleted after the pill folds away; a delete that moved the caret would pull focus out of the strip.
  it('keeps focus on the opened tab after the deleted tab finishes folding away', async () => {
    Object.assign(HTMLElement.prototype, {
      animate(): Animation {
        const animation = { cancel: vi.fn(), finish: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;

        setTimeout(() => {
          animation.onfinish?.call(animation, new Event('finish') as AnimationPlaybackEvent);
        }, 20);

        return animation;
      },
      getAnimations: (): Animation[] => [],
    });

    try {
      const instance = await boot([{ id: 'p0', type: 'paragraph', data: { text: 'before' } }, ...emptyTabs()]);

      // The caret was last in a paragraph, so a block delete would put it back there.
      instance.caret.setToBlock('p0');
      await settle();
      await removeByEmptyName(0);
      await new Promise(resolve => {
        setTimeout(resolve, 100);
      });
      await settle();

      expect(pills().map(pill => pill.getAttribute('data-tab-id'))).toEqual(['t2']);
      expect(pills()[0]).toHaveFocus();
    } finally {
      delete (HTMLElement.prototype as Partial<{ animate: unknown }>).animate;
      delete (HTMLElement.prototype as Partial<{ getAnimations: unknown }>).getAnimations;
    }
  });

  it('deletes the whole block when its only tab is removed from an emptied name', async () => {
    const instance = await boot([
      { id: 'p0', type: 'paragraph', data: { text: 'before' } },
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Only' }, parent: 'tabs', content: [] },
    ]);

    await removeByEmptyName(0);

    expect((await instance.save()).blocks.map(block => block.id)).toEqual(['p0']);
  });

  it('does not delete a tab on Delete in read-only mode', async () => {
    await boot(doc(), true);

    await pressOnPill(0, 'Delete');

    expect(pills().map(pill => pill.getAttribute('data-tab-id'))).toEqual(['t1', 't2']);
    expect(document.querySelector('[data-blok-id="t1"]')).not.toBeNull();
  });

  it('shows a New tab placeholder while a tab title is cleared', async () => {
    await boot(doc());

    const input = await renameInput(0);

    expect(input?.placeholder).toBe('New tab');
  });

  // Firefox has no field-sizing: content, so it sizes by `size`, which must not pad a short title.
  it('fits the title field fallback size to the title, or to the placeholder when empty', async () => {
    await boot(doc());

    const input = await renameInput(0);

    expect(input?.getAttribute('size')).toBe(String('Do'.length));

    if (input !== null) {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    expect(input?.getAttribute('size')).toBe(String('New tab'.length));
  });

  it('names a tab New tab when its title is left empty', async () => {
    const instance = await boot(doc());
    const input = await renameInput(0);

    if (input !== null) {
      input.value = '   ';
    }
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();

    const saved = await instance.save();

    expect(byType(saved, 'tab')[0].data.title).toBe('');
    expect(pills()[0].textContent).toBe('New tab');
  });

  it('opens the rename of a New tab empty, showing only the placeholder', async () => {
    await boot([
      { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: '' }, parent: 'tabs', content: [] },
    ]);

    const input = await renameInput(0);

    expect(input?.value).toBe('');
    expect(input?.placeholder).toBe('New tab');
  });

  it('opens the tab menu at its table width, in the editor locale', async () => {
    await boot(doc(), false, 'el');

    pills()[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();

    const popover = document.querySelector('[data-blok-popover-dense]');

    expect(popover instanceof HTMLElement ? popover.style.getPropertyValue('--width') : null).toBe(menuWidthPx('tabs-tab-menu', 'el'));
    expect(menuWidthPx('tabs-tab-menu', 'el')).not.toBe(menuWidthPx('tabs-tab-menu', 'en'));
  });

  it('packs the tab menu rows as tightly as the block settings menu', async () => {
    await boot(doc());

    pills()[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();

    expect(document.querySelector('[role="menu"][aria-label="Tab options"]')?.closest('[data-blok-popover-dense]')).not.toBeNull();
  });

  it('opens the tab menu 4px under the tab', async () => {
    await boot(doc());

    const pill = pills()[0];

    vi.spyOn(pill, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 100, 80, 32));
    pill.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();

    const popover = document.querySelector('[data-blok-popover-dense]');

    expect(popover instanceof HTMLElement ? popover.style.top : null).toBe('136px');
  });

  it('reopens the tab that was open when deleting the whole block is undone', async () => {
    const instance = await boot(doc());

    pills()[1].click();
    await settle();
    instance.module.yjsManager.stopCapturing();

    const index = instance.blocks.getBlockIndex('tabs');

    await instance.blocks.delete(index);
    await settle();
    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    expect(pills().map(pill => pill.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  });

  it('follows a remote rename of a tab', async () => {
    const instance = await boot(doc());

    await instance.blocks.update('t2', { title: 'Avoid' });
    await settle();

    expect(pills()[1].textContent).toBe('🚫Avoid');
  });
});

describe('tabs block: strip overflow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // A block that mounts hidden (a closed toggle, another tab) measures a
  // zero-width strip; only a later resize can tell it the tabs overflow.
  it('re-measures the edge fade when the strip changes size', async () => {
    const callbacks: ResizeObserverCallback[] = [];

    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(callback);
      }

      public observe(): void {}

      public disconnect(): void {}

      public unobserve(): void {}
    });

    await boot(doc());

    const scroller = document.querySelector<HTMLElement>('[data-blok-tabs-scroller]');

    if (scroller === null) {
      throw new Error('no scroller');
    }

    expect(scroller.hasAttribute('data-overflow-end')).toBe(false);

    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 600 });
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 300 });
    callbacks.forEach(callback => callback([], {} as ResizeObserver));

    expect(scroller.hasAttribute('data-overflow-end')).toBe(true);
  });

  // A web font that lands after mount widens the pills, not the strip.
  it('refits the open tab backdrop when its pill changes size', async () => {
    const observers: Array<{ callback: ResizeObserverCallback; targets: Set<Element> }> = [];

    vi.stubGlobal('ResizeObserver', class {
      private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element> };

      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: new Set() };
        observers.push(this.entry);
      }

      public observe(target: Element): void {
        this.entry.targets.add(target);
      }

      public disconnect(): void {
        this.entry.targets.clear();
      }

      public unobserve(target: Element): void {
        this.entry.targets.delete(target);
      }
    });

    await boot(doc());

    const pill = pills()[0];
    const indicator = document.querySelector<HTMLElement>('[data-blok-tabs-indicator]');

    if (indicator === null) {
      throw new Error('no indicator');
    }

    Object.defineProperty(pill, 'offsetWidth', { configurable: true, value: 84 });
    observers
      .filter(observer => observer.targets.has(pill))
      .forEach(observer => observer.callback([], {} as ResizeObserver));

    expect(indicator.style.width).toBe('84px');
    expect(indicator.hasAttribute('data-placed')).toBe(true);
  });
});
