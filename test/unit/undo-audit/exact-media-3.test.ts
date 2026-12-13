import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Area MEDIA, part 3 (jsdom half): embed URL form and overlay, embed menu,
 * code language / filename / lineNumbers, spacer keys and insert, table of
 * contents colors and refresh, inline images in table cells.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** A real press: the gesture starts on pointerdown, and mousedown clears the block selection. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

/** Clicks the newest row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const openMenu = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
};

/** Undo of a menu step selects the block in navigation mode; start from that state too. */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

/** The block's own control matching `selector`, not one inside a nested child. */
const ownControl = (b: Booted, id: string, selector: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const el = Array.from(holder.querySelectorAll<HTMLElement>(selector)).find(c => c.closest('[data-blok-id]') === holder);

  if (el === undefined) {
    throw new Error(`no ${selector} in ${id}`);
  }

  return el;
};

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'list-nested':
      return [{ id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: rootIds },
        ...inBox,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    case 'table-cell': {
      const tableInBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'tbl' } : bl));
      const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
      const content = [
        [{ blocks: rootIds, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return [
        P('before', 'before'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content },
          content: [...rootIds, ...others.map(o => o.id as string)],
        },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

type SavedBlock = { id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const savedOf = (after: { saved: unknown[] }): SavedBlock[] => after.saved as SavedBlock[];

const dataOf = (after: { saved: unknown[] }, id: string): Record<string, unknown> => {
  const found = savedOf(after).find(bl => bl.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const DRIVE = {
  service: 'googledrive',
  source: 'https://drive.google.com/file/d/abc/view',
  embed: 'https://drive.google.com/file/d/abc/preview',
  width: 600,
  height: 320,
};
const EMBED = (extra: Record<string, unknown> = {}): OutputBlockData => ({ id: 'e', type: 'embed', data: { ...DRIVE, ...extra } });
const CODE = (extra: Record<string, unknown> = {}): OutputBlockData =>
  ({ id: 'c', type: 'code', data: { code: 'x = 1', language: 'plain text', ...extra } });

describe('undo exactness: MEDIA part 3 (jsdom)', () => {
  let booted: Booted | null = null;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // jsdom has none; a press on a menu row reaches the rectangle selection.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    if (booted !== null) {
      mod(booted).blockSettings.close();
    }
    await booted?.destroy();
    booted = null;
    document.body.innerHTML = '';
    window.localStorage.clear();
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    it(`MEDIA-60 checkEmbed refuses a generic URL, the embed becomes a bookmark (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'e', type: 'embed', data: {} }]), {
        linkPaste: { allowGenericEmbed: true, checkEmbed: async () => ({ verdict: 'blocked' }) },
      });

      const { after } = await expectExactUndo(b, async () => {
        const input = ownControl(b, 'e', 'input') as HTMLInputElement;

        input.value = 'https://example.com/page';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        ownControl(b, 'e', 'form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
      });

      const card = savedOf(after).find(bl => bl.type === 'bookmark');

      expect(card?.data.url).toBe('https://example.com/page');
      expect(savedOf(after).some(bl => bl.type === 'embed')).toBe(false);
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    it(`MEDIA-62 align an iframe embed left from its overlay (${ctx})`, async () => {
      const b = await boot(place(ctx, [EMBED()]));
      const margins = (): string => {
        const fig = ownControl(b, 'e', '[data-role="embed-figure"]');

        return `${fig.style.marginLeft}|${fig.style.marginRight}`;
      };
      const start = margins();

      const { after } = await expectExactUndo(b, () => {
        ownControl(b, 'e', '[data-action="align-left"]').click();
      });

      expect(dataOf(after, 'e').alignment).toBe('left');
      // setAlignment writes the margins in place; undo rebuilds the figure.
      expect(margins(), 'figure margins after undo').toBe(start);
    });

    it(`MEDIA-62 toggle an iframe embed caption from its overlay (${ctx})`, async () => {
      const b = await boot(place(ctx, [EMBED()]));

      const { after } = await expectExactUndo(b, () => {
        ownControl(b, 'e', '[data-action="caption-toggle"]').click();
      });

      expect(dataOf(after, 'e').captionVisible).toBe(true);
    });
  }

  it('MEDIA-64 Replace from the embed menu clears embed and source (top)', async () => {
    const b = await boot(place('top', [EMBED()]));

    await escapeSelect(b, 'e');

    const { after } = await expectExactUndo(b, async () => {
      await openMenu(b, 'e');
      await pick('embed-replace');
    });

    // save() drops an embed with no source, or keeps it empty: either way the source is gone.
    expect(JSON.stringify(after.saved)).not.toContain('drive.google.com');
  });

  for (const ctx of ['top', 'table-cell']) {
    it(`MEDIA-65 link-card Delete removes a link-mode embed (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'e', type: 'embed', data: { service: '', source: 'https://example.com/x' } }]));

      const { after } = await expectExactUndo(b, () => {
        ownControl(b, 'e', '[data-role="embed-link-card-delete"]').click();
      });

      expect(savedOf(after).some(bl => bl.id === 'e')).toBe(false);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab', 'list-nested']) {
    it(`MEDIA-66 code language Python from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [CODE()]));

      await escapeSelect(b, 'c');

      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'c');
        await pick('code-language');
        await pick('code-language-python');
      });

      expect(dataOf(after, 'c').language).toBe('python');
    });
  }

  it('MEDIA-66 code language from the header picker button (top)', async () => {
    const b = await boot(place('top', [CODE()]));

    const { after } = await expectExactUndo(b, async () => {
      ownControl(b, 'c', '[data-blok-testid="code-language-btn"]').click();
      await settle();
      await pick('python');
    });

    expect(dataOf(after, 'c').language).toBe('python');
  });

  // Mermaid is in the e2e file: jsdom has no SVG getBBox, so the preview holds a jsdom error
  // string instead of the diagram. The stale preview itself also shows in Chromium.

  const editFilename = (b: Booted, value: string, end: 'Enter' | 'blur' | 'Escape') => async (): Promise<void> => {
    ownControl(b, 'c', '[data-blok-testid="code-filename"]').click();
    await settle();
    const input = ownControl(b, 'c', '[data-blok-testid="code-filename-input"]') as HTMLInputElement;

    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (end === 'blur') {
      input.blur();
      input.dispatchEvent(new FocusEvent('blur'));
    } else {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: end, bubbles: true, cancelable: true }));
    }
    await settle();
  };

  for (const ctx of ['top', 'table-cell']) {
    it(`MEDIA-67 code filename typed and committed with Enter (${ctx})`, async () => {
      const b = await boot(place(ctx, [CODE()]));

      const { after } = await expectExactUndo(b, editFilename(b, 'main.py', 'Enter'));

      expect(dataOf(after, 'c').filename).toBe('main.py');
    });
  }

  it('MEDIA-67 code filename committed on blur (top)', async () => {
    const b = await boot(place('top', [CODE()]));

    const { after } = await expectExactUndo(b, editFilename(b, 'main.py', 'blur'));

    expect(dataOf(after, 'c').filename).toBe('main.py');
  });

  it('MEDIA-67 code filename cleared to empty drops the key (top)', async () => {
    const b = await boot(place('top', [CODE({ filename: 'old.py' })]));

    const { after } = await expectExactUndo(b, editFilename(b, '', 'Enter'));

    expect(dataOf(after, 'c')).not.toHaveProperty('filename');
  });

  it('MEDIA-67 code filename Escape reverts with no write and no step (top)', async () => {
    const b = await boot(place('top', [CODE({ filename: 'old.py' })]));
    const before = await snapshot(b.editor, b.root);

    await editFilename(b, 'other.py', 'Escape')();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(after.saved).toEqual(before.saved);
    expect(after.model).toEqual(before.model);
    expect(b.editor.history.canUndo()).toBe(false);
  });

  it('MEDIA-73 code lineNumbers turned off via blocks.update (top)', async () => {
    const b = await boot(place('top', [CODE()]));

    const { after } = await expectExactUndo(b, async () => {
      await api(b).update('c', { lineNumbers: false });
    });

    expect(dataOf(after, 'c').lineNumbers).toBe(false);
  });

  for (const ctx of ['top', 'column']) {
    it(`MEDIA-75 ArrowDown on a focused spacer grip grows it (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 's', type: 'spacer', data: { height: 60 } }]));

      const { after } = await expectExactUndo(b, () => {
        const grip = ownControl(b, 's', '[data-blok-spacer-grip="bottom"]');

        grip.focus();
        grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      });

      expect(dataOf(after, 's').height).toBeGreaterThan(60);
    });
  }

  it('MEDIA-75 three ArrowDown presses on a spacer grip (top)', async () => {
    const b = await boot(place('top', [{ id: 's', type: 'spacer', data: { height: 60 } }]));

    const { after } = await expectExactUndo(b, () => {
      const grip = ownControl(b, 's', '[data-blok-spacer-grip="bottom"]');

      grip.focus();
      for (let i = 0; i < 3; i++) {
        grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      }
    });

    expect(dataOf(after, 's').height).toBeGreaterThan(60);
  });

  for (const ctx of ['top', 'column']) {
    it(`MEDIA-76 insert a fresh spacer with no stored height (${ctx})`, async () => {
      const b = await boot(place(ctx, [P('a', 'anchor')]));

      const { after } = await expectExactUndo(b, async () => {
        await api(b).insertAt('spacer', {}, { parentId: ctx === 'top' ? null : 'box', position: { after: 'a' }, id: 'sp' });
      });

      expect(savedOf(after).find(bl => bl.id === 'sp')?.type).toBe('spacer');
    });
  }

  const TOC: OutputBlockData = { id: 't', type: 'toc', data: {} };
  const tocColor = (b: Booted, field: 'textColor' | 'backgroundColor', color: string) => async (): Promise<void> => {
    await openMenu(b, 't');
    await pick('block-color');
    const el = document.querySelector<HTMLElement>(`[data-blok-testid="block-color-swatch-${field}-${color}"]`);

    if (el === null) {
      throw new Error(`no swatch ${field}-${color}`);
    }
    press(el);
    await settle();
  };

  for (const ctx of ['top', 'toggle', 'column']) {
    it(`MEDIA-79 table of contents text color red from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [TOC, { id: 'h', type: 'header', data: { text: 'Heading', level: 2 } }]));

      await escapeSelect(b, 't');

      const { after } = await expectExactUndo(b, tocColor(b, 'textColor', 'red'));

      expect(dataOf(after, 't').textColor).toBe('red');
    });
  }

  it('MEDIA-79 table of contents background cleared with Default (top)', async () => {
    const b = await boot(place('top', [{ id: 't', type: 'toc', data: { backgroundColor: 'blue' } }, { id: 'h', type: 'header', data: { text: 'Heading', level: 2 } }]));

    await escapeSelect(b, 't');

    const { after } = await expectExactUndo(b, tocColor(b, 'backgroundColor', 'default'));

    expect(dataOf(after, 't')).not.toHaveProperty('backgroundColor');
  });

  it('MEDIA-80 heading edit refreshes the table of contents without a write of its own (top)', async () => {
    const b = await boot(place('top', [TOC, { id: 'h', type: 'header', data: { text: 'Old', level: 2 } }]));

    const { before, after } = await expectExactUndo(b, async () => {
      await api(b).update('h', { text: 'New' });
    });

    expect(dataOf(after, 't')).toEqual(dataOf(before, 't'));
    expect(holderOf(b.root, 't').textContent).toContain('Old');
  });

  it('MEDIA-85 inline image in a table cell survives undo of an edit in another cell (table-cell)', async () => {
    const b = await boot(place('table-cell', [P('cimg', 'pic <img src="https://example.com/a.png"> here')]));

    const { after } = await expectExactUndo(b, async () => {
      await api(b).update('c11', { text: 'B2 edited' });
    });

    expect(JSON.stringify(dataOf(after, 'c11'))).toContain('B2 edited');
    expect(JSON.stringify(after.saved)).toContain('https://example.com/a.png');
  });
});
