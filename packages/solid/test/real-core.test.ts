/** The parts of the package together, on the real core. `BlokEditor` alone is in `editor-real-core.test.ts`. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { Bookmark } from '../../../src/tools/link/bookmark';
import { Paragraph } from '../../../src/tools/paragraph';
import { BlokContent } from '../src/BlokContent';
import { BlokEditor } from '../src/BlokEditor';
import { BlokTitle } from '../src/BlokTitle';
import type { SolidBlockRenderProps } from '../src/block-types';
import { useBlokInstance } from '../src/blok-instance';
import { createBlok } from '../src/createBlok';
import { createSolidBlock } from '../src/createSolidBlock';
import { BlokProvider } from '../src/provider';
import { solid } from '../src/solid-runtime';
import type { BlokEditorHandle, BlokEditorProps, CreateBlokConfig } from '../src/types';
import { useBlocks } from '../src/useBlocks';
import { CounterBlock, type CounterData } from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, renderView, settle } from './fixtures/harness';
import { BOOT, readyEditor, startEditor } from './fixtures/real-editor';

vi.setConfig({ testTimeout: 60_000 });

const Counter = createSolidBlock<CounterData>({
  type: 'counter',
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
});

/** Lists its children by their text length, as a container with a summary does. */
const Outline = createSolidBlock<Record<string, never>>({
  type: 'outline',
  propSchema: {},
  statics: { ownsChildren: true },
  component: (props: SolidBlockRenderProps<Record<string, never>>) => {
    const blocks = useBlocks(useBlokInstance(), { within: () => props.block.id });

    return [
      el('output', {}, () => () => blocks.getChildren(props.block.id).map(({ id }) => id).join()),
      solid.component(solid.untrack(() => props.BlockChildren), {}),
    ];
  },
});

const tools: CreateBlokConfig['tools'] = { paragraph: Paragraph, counter: Counter, outline: Outline };
const paragraph = (id: string, parent?: string): OutputData['blocks'][number] => ({
  id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }),
});
const counterDoc = (label = 'n'): OutputData => ({ blocks: [{ id: 'c', type: 'counter', data: { count: 1, label } }] });

afterEach(async () => {
  await cleanup();
  // Core ends its work on the next steps.
  await new Promise((resolve) => setTimeout(resolve, 100));
  vi.restoreAllMocks();
});

describe('Solid blocks in BlokEditor', () => {
  it('see the app, take new tool options in place, and save', async () => {
    const onSave = vi.fn();
    const withAccent = (accent: string): BlokEditorProps['tools'] => ({ ...tools, counter: { class: Counter, accent } });
    const view = await startEditor({ tools: withAccent('red'), data: counterDoc(), onSave }, { theme: 'dark' });
    const node = view.target.querySelector<HTMLElement>('.view');

    expect(node?.dataset).toMatchObject({ theme: 'dark', accent: 'red' });
    view.set({ tools: withAccent('blue') });
    expect(node?.dataset.accent).toBe('blue');
    view.target.querySelector<HTMLElement>('.add')?.click();
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled(), BOOT);

    expect(onSave.mock.lastCall?.[0]).toMatchObject({ blocks: [{ data: { count: 2 } }] });
    expect(node?.textContent).toBe('n:2');
    expect(node?.isConnected).toBe(true);
    expect(solid.untrack(() => view.handle.instance()) === view.editor).toBe(true);
  });

  it('follow new data of the host in place', async () => {
    const view = await startEditor({ tools, data: counterDoc('one') });

    view.set({ data: counterDoc('two') });
    await vi.waitFor(() => expect(view.target.querySelector('.view')?.textContent).toBe('two:1'), BOOT);
  });

  it('read their own children with useBlocks and useBlokInstance', async () => {
    const view = await startEditor({
      tools,
      data: { blocks: [{ id: 'o', type: 'outline', data: {}, content: ['a', 'b'] }, paragraph('a', 'o'), paragraph('b', 'o')] },
    });
    const list = (): string | null | undefined => view.target.querySelector('output')?.textContent;

    expect(list()).toBe('a,b');
    await view.editor.blocks.delete(view.editor.blocks.getBlockIndex('a'));
    await settle();
    expect(list()).toBe('b');
    view.editor.history.undo();
    await vi.waitFor(() => expect(list()).toBe('a,b'));
  });

  it('that break leave the other blocks and the page alive', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = createSolidBlock({
      type: 'broken',
      propSchema: {},
      component: () => {
        throw new Error('no picture');
      },
    });
    const label = solid.cell('one');
    const box: { handle: BlokEditorHandle | null } = { handle: null };
    const { target } = renderView(() => [
      solid.component(BlokEditor, {
        tools: { ...tools, broken: Broken },
        data: { blocks: [{ id: 'x', type: 'broken', data: {} }, ...counterDoc().blocks] },
        ref: (handle: BlokEditorHandle) => {
          box.handle = handle;
        },
      }),
      el('footer', {}, () => () => label.get()),
    ]);
    const editor = await readyEditor(box.handle);

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('[Blok]'), expect.objectContaining({ message: 'no picture' }));
    target.querySelector<HTMLElement>('.add')?.click();
    label.set('two');
    await settle();
    expect(target.querySelector('.view')?.textContent).toBe('n:2');
    expect(target.querySelector('footer')?.textContent).toBe('two');
    expect((await editor.save()).blocks.map(({ id }) => id)).toEqual(['x', 'c']);
  });
});

describe('the parts of an editor from createBlok', () => {
  it('put the title and the content where the host wants them, with the tools of the provider', async () => {
    const { target } = renderView(() =>
      solid.component(BlokProvider, {
        defaults: { tools: { counter: Counter } },
        get children() {
          return solid.component(() => {
            const editor = createBlok(() => ({
              tools: { paragraph: Paragraph },
              pageTitle: true,
              data: { title: 'Plan', blocks: [...counterDoc().blocks, paragraph('p')] },
            }));
            const props = {
              get editor() {
                return editor();
              },
            };

            return [
              el('header', {}, () => solid.component(BlokTitle, props)),
              el('article', {}, () => solid.component(BlokContent, props)),
            ];
          }, {});
        },
      })
    );
    const text = (selector: string): string | null | undefined => target.querySelector(selector)?.textContent;

    await vi.waitFor(() => expect(text('article .view')).toBe('n:1'), BOOT);
    expect(text('header')).toContain('Plan');
    expect(text('article')).not.toContain('Plan');
    expect(text('article [data-blok-id="p"]')).toContain('p');
  });
});

describe('collaboration', () => {
  /** A line that never opens. */
  const socket = () => ({
    binaryType: 'arraybuffer', readyState: 0, protocol: '',
    onopen: null, onmessage: null, onclose: null, onerror: null,
    send: vi.fn(), close: vi.fn(),
  });

  it('keeps the editor and its line when the host passes a new inline socketFactory', async () => {
    const opened: string[] = [];
    const sockets: ReturnType<typeof socket>[] = [];
    const inline = (name: string): CreateBlokConfig['collaboration'] => ({
      doc: 'plan',
      socketFactory: (url: string) => {
        const line = socket();

        opened.push(`${name} ${url}`);
        sockets.push(line);

        return line;
      },
    });
    const view = await startEditor({
      // Core sets up a bookmark tool of its own with `server`, and needs its class.
      tools: { paragraph: Paragraph, bookmark: Bookmark } as BlokEditorProps['tools'],
      server: 'https://blok.test',
      collaboration: inline('first'),
      theme: 'light',
    });

    await vi.waitFor(() => expect(opened).toHaveLength(1), BOOT);
    expect(opened[0]).toMatch(/^first wss:\/\/blok\.test\/.*plan/);

    view.set({ collaboration: inline('second'), theme: 'dark' });
    await settle();
    view.set({ collaboration: inline('third') });
    await settle();

    expect(solid.untrack(() => view.handle.instance()) === view.editor).toBe(true);
    expect(view.editor.theme.get()).toBe('dark');
    expect(opened).toHaveLength(1);
    expect(sockets[0].close).not.toHaveBeenCalled();
    await expect(view.editor.saver.flush()).resolves.toBeUndefined();
    view.destroy();
    await vi.waitFor(() => expect(sockets[0].close).toHaveBeenCalled(), BOOT);
    expect(opened).toHaveLength(1);
  });
});
