import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlockAPI, OutputBlockData } from '@/types';
import { Blok } from '@bloklabs/core';
import { blockTextAsHtml } from '../../../test/unit/helpers/saved-as-html';
import { loadPasteEngine } from '../../../test/unit/helpers/paste-engine';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';
import { createBlockRegistry } from '../src/block-registry';
import type { SolidBlockRenderProps, SolidBlockViewProps } from '../src/block-types';
import { createSolidBlock } from '../src/createSolidBlock';
import { createSolidInlineTool } from '../src/createSolidInlineTool';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY } from '../src/keys';
import { solid } from '../src/solid-runtime';
import {
  ContainerBlock,
  CounterBlock,
  InlineIcon,
  ListBlock,
  type ContainerData,
  type CounterData,
  type ListData,
} from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, hostEffect, renderView, settle } from './fixtures/harness';
import { appScope } from './fixtures/tool-options';

/** The tool factories against the real core, no mocks. The editor is put together by hand. */
vi.setConfig({ testTimeout: 60_000 });

type NoteData = { text: string };

/** Shows its text, and throws on one word. */
const NoteBlock = (props: SolidBlockRenderProps<NoteData>): unknown => [
  el(
    'div',
    {
      class: 'note',
      get contenteditable() {
        return String(!props.readOnly);
      },
    },
    () => () => {
      if (props.data.text === 'bad') {
        throw new Error('bad data');
      }

      return props.data.text;
    }
  ),
  el('button', { class: 'swap', onClick: () => props.commit({ text: props.data.text === 'Hello' ? 'مرحبا' : 'Hello' }) }),
];

const NoteView = (props: SolidBlockViewProps<NoteData>): unknown => el('p', { class: 'note-view' }, () => () => props.data.text);

const onCreated = vi.fn((block: BlockAPI): string => block.id);
const Counter = createSolidBlock<CounterData>({
  type: 'counter',
  toolbox: { title: 'Counter' },
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
  statics: { conversionConfig: { export: 'label', import: 'label' } },
  onCreated,
});
const Box = createSolidBlock<ContainerData>({
  type: 'box',
  toolbox: { title: 'Box' },
  propSchema: { open: { default: true }, mark: { default: 'a' } },
  component: ContainerBlock,
  statics: { ownsChildren: true, conversionConfig: { export: 'mark', import: 'mark' } },
});
const List = createSolidBlock<ListData>({ type: 'list', propSchema: { rows: { default: [] } }, component: ListBlock });
const noteSpec = {
  type: 'note',
  propSchema: { text: { default: '' } },
  component: NoteBlock,
};
const Note = createSolidBlock<NoteData>({
  ...noteSpec,
  statics: { pasteConfig: { tags: ['SUMMARY'] } },
  merge: ({ data, commit }, next) => commit({ text: `${data.text}${next.text ?? ''}` }),
  onPaste: ({ commit }, event) => {
    const pasted = event.detail;

    if ('data' in pasted && pasted.data instanceof HTMLElement) {
      commit({ text: pasted.data.textContent ?? '' });
    }
  },
});
const Viewed = createSolidBlock<NoteData>({ ...noteSpec, type: 'viewed', viewComponent: NoteView });
const Marker = createSolidInlineTool({
  type: 'marker',
  title: 'Marker',
  component: InlineIcon,
  mark: { tag: 'span', className: 'hl' },
});
const tools = { counter: Counter, box: Box, list: List, note: Note, viewed: Viewed, marker: Marker };

const paragraph = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }),
});
const boxDoc = (): OutputBlockData[] => [
  { id: 'box', type: 'box', data: {}, content: ['a', 'b'] }, paragraph('a', 'box'), paragraph('b', 'box'), paragraph('c'),
];
const note = (id: string, text: string): OutputBlockData => ({ id, type: 'note', data: { text } });

const stops = new Set<() => void>();

/** What `createBlok` and `BlokContent` do for a tool: the registry in its config, and the attach. */
const start = async (blocks: OutputBlockData[], options: { readOnly?: boolean } = {}) => {
  const registry = createBlockRegistry();
  const root = document.body.appendChild(document.createElement('div'));
  const wired = Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      { class: tool, config: { [BLOK_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: name } },
    ])
  );
  const editor = new Blok({
    ...options,
    holder: root,
    tools: { paragraph: { class: Paragraph, inlineToolbar: true }, table: Table, ...wired },
    data: { blocks },
  });

  await editor.isReady;
  const detach = registry.attach(appScope('dark'), () => editor);

  stops.add(() => {
    detach();
    editor.destroy();
  });
  // Core calls `rendered()` of the blocks in the next frame.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await settle();

  return { root, editor };
};

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });
const find = (root: Element, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`no ${selector}`);
  }

  return found;
};
const press = async (root: Element, selector: string): Promise<void> => {
  find(root, selector).click();
  await settle();
};
const textsOf = (root: Element, selector: string): (string | null)[] =>
  [...root.querySelectorAll(selector)].map((element) => element.textContent);
const slotIds = (root: Element): (string | null)[] =>
  [...(root.querySelector('[data-blok-id="box"] [data-blok-nested-blocks]')?.children ?? [])].map((child) =>
    child.getAttribute('data-blok-id')
  );
const step = (root: Element, id: string | null): string | null | undefined =>
  root.querySelector(`[data-blok-id="${id}"]`)?.getAttribute('data-step-index');
const steps = (root: Element): (string | null | undefined)[] => slotIds(root).map((id) => step(root, id));
const saved = async (editor: Blok): Promise<OutputBlockData[]> => (await editor.save()).blocks;
const savedIds = async (editor: Blok): Promise<(string | undefined)[]> => (await saved(editor)).map(({ id }) => id);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  stops.forEach((stop) => stop());
  stops.clear();
  await cleanup();
  vi.restoreAllMocks();
});

describe('a Solid block in the real core', () => {
  it('is drawn with the contexts of the app, edited and saved', async () => {
    const { root, editor } = await start([{ id: 'n', type: 'counter', data: { count: 1 } }]);

    expect(textsOf(root, '.view')).toEqual(['n:1']);
    expect(find(root, '.view').dataset.theme).toBe('dark');
    await press(root, '.add');

    expect((await saved(editor))[0].data).toEqual({ count: 2, label: 'n' });
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('follows undo and redo of its own commit in place', async () => {
    const { root, editor } = await start([{ id: 'n', type: 'counter', data: { count: 1 } }]);
    const node = find(root, '.view');

    await press(root, '.click');
    await press(root, '.add');
    expect(node.textContent).toBe('n:2');
    editor.history.undo();
    await until(() => expect(node.textContent).toBe('n:1'));
    editor.history.redo();
    await until(() => expect(node.textContent).toBe('n:2'));

    expect(node.isConnected).toBe(true);
    expect(node.dataset.clicks).toBe('1');
    expect((await saved(editor))[0].data).toEqual({ count: 2, label: 'n' });
  });

  it('saves every edit of a block that commits its own list again', async () => {
    const { root, editor } = await start([{ id: 'l', type: 'list', data: { rows: [{ name: 'a' }] } }]);

    await press(root, '.push');
    expect((await saved(editor))[0].data).toEqual({ rows: [{ name: 'a' }, { name: 'row 1' }] });
    await press(root, '.rename');
    expect((await saved(editor))[0].data).toEqual({ rows: [{ name: 'renamed' }, { name: 'row 1' }] });

    editor.history.undo();
    await until(() => expect(textsOf(root, 'li')[0]).toBe('a'));
  });

  it('takes a saved document the host edits in place and sends back', async () => {
    const { root, editor } = await start([{ id: 'l', type: 'list', data: { rows: [{ name: 'a' }] } }]);
    const [{ data }] = await saved(editor);

    (data as ListData).rows.push({ name: 'b' });
    await editor.blocks.update('l', data);

    expect(textsOf(root, 'li')).toEqual(['a', 'b']);
  });

  it('tells onCreated about an insert', async () => {
    const { editor } = await start([paragraph('c')]);

    editor.blocks.insert('counter');
    await settle();

    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it('is filled by a paste its pasteConfig claims', async () => {
    const { root, editor } = await start([{ id: 'p', type: 'paragraph', data: { text: '' } }]);
    const line = find(root, '[data-blok-id="p"] [data-blok-tool="paragraph"]');
    const clipboard: Record<string, string> = { 'text/html': '<summary>Why?</summary>', 'text/plain': 'Why?' };

    // jsdom does not reflect the property to the attribute; a browser does.
    line.setAttribute('contenteditable', 'true');
    line.focus();
    editor.caret.setToBlock('p', 'end');
    await loadPasteEngine();
    line.dispatchEvent(
      Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard) },
      })
    );

    await until(() => expect(textsOf(root, '.note')).toEqual(['Why?']));
    expect((await saved(editor)).map(({ type, data }) => [type, data])).toEqual([['note', { text: 'Why?' }]]);
  });

  it('joins the next block on Backspace, and undo splits them again', async () => {
    const { root, editor } = await start([note('one', 'a'), note('two', 'b')]);
    const second = find(root, '[data-blok-id="two"] .note');

    second.focus();
    editor.caret.setToBlock('two', 'start');
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true, cancelable: true }));

    await until(() => expect(textsOf(root, '.note')).toEqual(['ab']));
    expect((await saved(editor)).map(({ id, data }) => [id, data])).toEqual([['one', { text: 'ab' }]]);
    await settle();
    editor.history.undo();
    await until(() => expect(textsOf(root, '.note')).toEqual(['a', 'b']));
  });

  it('comes from a turn-into and goes back with undo', async () => {
    const { root, editor } = await start([paragraph('p')]);

    await editor.blocks.convert('p', 'counter');
    await settle();
    expect(textsOf(root, '.view')).toEqual(['p:0']);
    expect(onCreated).toHaveBeenCalledTimes(1);
    editor.history.undo();
    await until(() => expect(root.querySelector('.view')).toBeNull());

    expect((await saved(editor)).map(({ type }) => type)).toEqual(['paragraph']);
  });

  it('has its own text direction, through every way its text can change', async () => {
    const { root, editor } = await start([note('n', 'مرحبا')]);
    const direction = (): string | null => find(root, '[data-blok-id="n"] [data-blok-element-content]').getAttribute('dir');

    expect(direction()).toBe('rtl');
    await editor.blocks.update('n', { text: 'Hello' });
    await settle();
    expect(direction()).toBe('ltr');
    await press(root, '.swap');
    expect(direction()).toBe('rtl');
    await editor.readOnly.set(true);
    await settle();
    expect(direction()).toBe('rtl');
    await editor.readOnly.set(false);
    await settle();
    expect(direction()).toBe('rtl');
  });

  it('has its text direction on a read-only first draw', async () => {
    const { root } = await start([note('n', 'مرحبا')], { readOnly: true });

    expect(find(root, '.note').getAttribute('contenteditable')).toBe('false');
    expect(find(root, '[data-blok-id="n"] [data-blok-element-content]').getAttribute('dir')).toBe('rtl');
  });

  it('switches to read-only in place, and to its view when it has one', async () => {
    const { root, editor } = await start([{ id: 'n', type: 'counter', data: { count: 5 } }, { id: 'v', type: 'viewed', data: { text: 'x' } }]);
    const node = find(root, '.view');

    await editor.readOnly.set(true);
    await settle();
    expect([node.isConnected, node.dataset.readOnly]).toEqual([true, 'true']);
    expect([textsOf(root, '.note-view'), textsOf(root, '.note')]).toEqual([['x'], []]);

    await editor.blocks.update('v', { text: 'y' });
    expect(textsOf(root, '.note-view')).toEqual(['y']);
    await editor.readOnly.set(false);
    await settle();
    expect([textsOf(root, '.note-view'), textsOf(root, '.note')]).toEqual([[], ['y']]);
  });

  it('that throws leaves its neighbors alone, keeps its data, and is drawn again once the data is fixed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { root, editor } = await start([note('one', 'bad'), note('two', 'fine')]);

    expect(textsOf(root, '.note')).toEqual(['fine']);
    expect(log.mock.calls.filter(([text]) => text === '[Blok] A block component threw.')).toHaveLength(1);
    expect((await saved(editor))[0].data).toEqual({ text: 'bad' });

    await editor.blocks.update('one', { text: 'good' });
    expect(textsOf(root, '.note')).toEqual(['good', 'fine']);
    await editor.blocks.update('one', { text: 'bad' });
    expect(textsOf(root, '.note')).toEqual(['fine']);
    await editor.blocks.update('one', { text: 'again' });
    expect(textsOf(root, '.note')).toEqual(['again', 'fine']);
  });
});

describe('a Solid container in the real core', () => {
  it('shows and marks its children after a load', async () => {
    const { root, editor } = await start(boxDoc());

    expect([slotIds(root), steps(root)]).toEqual([['a', 'b'], ['0', '1']]);
    expect(await savedIds(editor)).toEqual(['box', 'a', 'b', 'c']);
  });

  it('follows an insert, a removal and a move without a change of its own data', async () => {
    const { root, editor } = await start(boxDoc());

    editor.blocks.insertInsideParent('box', 0);
    await settle();
    expect(slotIds(root)).toHaveLength(3);
    expect(step(root, 'b')).toBe('2');

    editor.blocks.setBlockParent('b', null);
    await settle();
    expect(slotIds(root)).not.toContain('b');
    expect(step(root, 'b')).toBeNull();

    await editor.blocks.delete(editor.blocks.getBlockIndex('a'));
    await settle();
    expect(slotIds(root)).toHaveLength(1);
  });

  it('takes a child that an effect of the host adds, once', async () => {
    const { root, editor } = await start(boxDoc());
    const go = solid.cell(false);
    const add = vi.fn(() => {
      // The limit ends the loop of a broken build.
      if (add.mock.calls.length < 5) {
        editor.blocks.insertInsideParent('box', 1);
      }
    });

    renderView(() => {
      hostEffect(
        () => go.get(),
        (on) => {
          if (on) {
            add();
          }
        }
      );

      return null;
    });
    go.set(true);
    await settle();

    expect(add).toHaveBeenCalledTimes(1);
    expect(slotIds(root)).toHaveLength(3);
    expect(steps(root)).toEqual(['0', '1', '2']);
  });

  it('marks its children again after undo and redo of a new order', async () => {
    const { root, editor } = await start(boxDoc());

    editor.blocks.moveTo('b', { parentId: 'box', position: 'start' });
    await until(() => expect([slotIds(root), steps(root)]).toEqual([['b', 'a'], ['0', '1']]));
    editor.history.undo();
    await until(() => expect([slotIds(root), steps(root)]).toEqual([['a', 'b'], ['0', '1']]));
    editor.history.redo();
    await until(() => expect([slotIds(root), steps(root)]).toEqual([['b', 'a'], ['0', '1']]));
  });

  it('has its children again after undo and redo of a removal', async () => {
    const { root, editor } = await start(boxDoc());

    await editor.blocks.delete(editor.blocks.getBlockIndex('a'));
    await settle();
    expect(slotIds(root)).toEqual(['b']);
    editor.history.undo();
    await until(() => expect([slotIds(root), steps(root)]).toEqual([['a', 'b'], ['0', '1']]));
    editor.history.redo();
    await until(() => expect(slotIds(root)).toEqual(['b']));
  });

  it('has its children again after undo of a turn-into', async () => {
    const { root, editor } = await start(boxDoc());

    await editor.blocks.convert('box', 'counter');
    await settle();
    expect(root.querySelector('.fold')).toBeNull();
    editor.history.undo();
    await until(() => expect([slotIds(root), steps(root)]).toEqual([['a', 'b'], ['0', '1']]));

    expect(await savedIds(editor)).toEqual(['box', 'a', 'b', 'c']);
  });

  it('announces its children once for one change of a signal', async () => {
    const { root, editor } = await start(boxDoc());
    const settled = vi.fn();

    editor.on('block:childrenMounted', settled);
    await press(root, '.local');

    expect(find(root, '[data-blok-id="a"]').dataset.local).toBe('two');
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('shows a child table again after a fold and an unfold, and saves while folded', async () => {
    const { root, editor } = await start([
      { id: 'box', type: 'box', data: {}, content: ['t'] },
      {
        id: 't', type: 'table', parent: 'box', content: ['a', 'b'],
        data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] },
      },
      paragraph('a', 't'),
      paragraph('b', 't'),
    ]);
    const cells = (): string[] => textsOf(root, '[data-blok-table-cell]').map((text) => (text ?? '').trim());

    await until(() => expect(cells()).toEqual(['a', 'b']));
    await press(root, '.fold');
    expect(cells()).toEqual([]);
    expect(await savedIds(editor)).toEqual(['box', 't', 'a', 'b']);
    await press(root, '.fold');
    expect(cells()).toEqual(['a', 'b']);
  });
});

describe('a Solid inline tool in the real core', () => {
  it('marks the selection with a span from the toolbar, and the span survives a save and a load', async () => {
    const { root, editor } = await start([paragraph('word')]);
    const line = find(root, '[data-blok-id="word"] [data-blok-tool="paragraph"]');
    const range = document.createRange();

    // jsdom does not reflect the property to the attribute; a browser does.
    line.setAttribute('contenteditable', 'true');
    range.selectNodeContents(line);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    editor.inlineToolbar.open();
    await until(() => expect(document.querySelector('.inline-icon')?.textContent).toBe('false:'));
    find(document.body, '.inline-icon').click();
    await until(() => expect(line.querySelector('span.hl')?.textContent).toBe('word'));
    await until(() => expect(document.querySelector('.inline-icon')?.textContent).toBe('true:'));

    const blocks = await saved(editor);

    expect(blockTextAsHtml(blocks[0])).toBe('<span class="hl">word</span>');
    const again = await start(blocks);

    expect(textsOf(again.root, 'span.hl')).toEqual(['word']);
    expect(blockTextAsHtml((await saved(again.editor))[0])).toBe('<span class="hl">word</span>');
  });
});
