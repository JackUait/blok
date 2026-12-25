/** The editor part of the adapter against the real core, no mocks. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { blockTextAsHtml } from '../../../test/unit/helpers/saved-as-html';
import { Paragraph } from '../../../src/tools/paragraph';
import { BlokContent } from '../src/BlokContent';
import { BlokEditor } from '../src/BlokEditor';
import { createBlok } from '../src/createBlok';
import { solid } from '../src/solid-runtime';
import type { BlokEditorHandle, BlokEditorProps, CreateBlokConfig, SaveInfo } from '../src/types';
import { useBlocks } from '../src/useBlocks';
import { el } from './fixtures/element';
import { cleanup, renderComponent, renderView, settle } from './fixtures/harness';
import { batched } from './fixtures/hosts';

vi.setConfig({ testTimeout: 60_000 });

const BOOT = { timeout: 30_000 };
const ID = 'aaaaaaaaaa';
const doc = (text: string): OutputData => ({ blocks: [{ id: ID, type: 'paragraph', data: { text } }] });
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Saves 60 ms after it is asked, so the last save of an editor lands after the next one took over. */
class SlowParagraph extends Paragraph {
  public override save(element: HTMLDivElement): ReturnType<Paragraph['save']> {
    const saved = super.save(element);

    return new Promise((resolve) => setTimeout(() => resolve(saved), 60)) as unknown as ReturnType<Paragraph['save']>;
  }
}

const tools: CreateBlokConfig['tools'] = { paragraph: Paragraph };
const slowTools = { paragraph: SlowParagraph } as unknown as CreateBlokConfig['tools'];

/** Core saves rich text. A document no editor saved yet still has the string it began with. */
const textOf = (data: OutputData | null | undefined): string => {
  const block = data?.blocks[0];

  return block === undefined ? '' : String(blockTextAsHtml(block, { allowHtml: true }));
};

const box: { handle: BlokEditorHandle | null } = { handle: null };
const takeRef = (handle: BlokEditorHandle): void => {
  box.handle = handle;
};
const editorNow = () => solid.untrack(() => box.handle?.instance() ?? null);

/** Wait for a ready editor other than `old`. */
const ready = async (old: unknown = null) => {
  await vi.waitFor(() => {
    const editor = editorNow();

    // Compared outside `expect`: a failure would print the whole editor.
    expect(editor !== null && editor !== old).toBe(true);
  }, BOOT);
  const editor = editorNow();

  if (editor === null) {
    throw new Error('not ready');
  }

  return editor;
};

/** Edit the paragraph. Core hears about it through a mutation observer, a step later. */
const type = async (text: string): Promise<void> => {
  await editorNow()?.blocks.update(ID, { text });
  await wait(0);
};

const shown = (target: HTMLElement): string =>
  [...target.querySelectorAll('[data-blok-tool="paragraph"]')].map((node) => node.textContent).join();

/** How many paragraphs take text. jsdom shows this property in no attribute. */
const editable = (target: HTMLElement): number =>
  [...target.querySelectorAll<HTMLElement>('[data-blok-tool="paragraph"]')].filter((node) => node.contentEditable === 'true').length;

/** Documents with a place each, or one setter for all. */
const switcher = (given: { tools: CreateBlokConfig['tools']; oneSetter: boolean }) => {
  const docs = solid.cell<Record<string, OutputData>>({ A: doc('A'), B: doc('B') });
  const one = solid.cell<OutputData>(doc('A'));
  const id = solid.cell('A');
  const visible = solid.cell(true);
  const saves: Array<[unknown, string]> = [];
  const view = renderView(() =>
    el('main', {}, () => () =>
      visible.get()
        ? solid.component(BlokEditor, {
            tools: given.tools,
            ref: takeRef,
            get recreateKey() {
              return id.get();
            },
            get data() {
              return given.oneSetter ? one.get() : docs.get()[id.get()];
            },
            onSave: (saved: OutputData, _api: unknown, info: SaveInfo) => {
              saves.push([info.recreateKey, textOf(saved)]);
              if (given.oneSetter) {
                one.set(saved);
              } else {
                docs.set({ ...solid.untrack(() => docs.get()), [String(info.recreateKey)]: saved });
              }
            },
          })
        : null
    )
  );

  return {
    ...view,
    saves,
    open: (next: string): void =>
      batched(() => {
        id.set(next);
        one.set(doc(next));
      }),
    recreate: (): void => batched(() => id.set('A again')),
    hide: (): void => batched(() => visible.set(false)),
    texts: () => Object.fromEntries(Object.entries(solid.untrack(() => docs.get())).map(([key, value]) => [key, textOf(value)])),
    text: () => textOf(solid.untrack(() => one.get())),
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  box.handle = null;
});

afterEach(async () => {
  await cleanup();
  // Core ends its work on the next steps.
  await wait(100);
  vi.restoreAllMocks();
});

describe('BlokEditor with the real core', () => {
  const start = async (props: BlokEditorProps) => {
    const view = renderComponent<BlokEditorProps>(BlokEditor, { tools, ref: takeRef, ...props });

    return { view, editor: await ready() };
  };

  it('draws the document in the page and follows new data', async () => {
    const { view } = await start({ data: doc('one') });

    expect(shown(view.target)).toBe('one');
    view.set({ data: doc('two') });
    await vi.waitFor(() => expect(shown(view.target)).toBe('two'));
    expect(textOf(await box.handle?.save())).toBe('two');
  });

  it('applies live keys on the running editor, and goes read-only and back', async () => {
    const { view, editor } = await start({ data: doc('one'), readOnly: false, theme: 'light', width: 'narrow' });

    expect(editor.width.get()).toBe('narrow');
    expect(editable(view.target)).toBeGreaterThan(0);
    view.set({ readOnly: true, theme: 'dark', width: 'full' });
    await vi.waitFor(() => expect(editor.readOnly.isEnabled).toBe(true));
    await vi.waitFor(() => expect(editable(view.target)).toBe(0));
    expect([editor.theme.get(), editor.width.get()]).toEqual(['dark', 'full']);
    view.set({ readOnly: false });
    await vi.waitFor(() => expect(editable(view.target)).toBeGreaterThan(0));
    expect(shown(view.target)).toBe('one');
    expect(editorNow() === editor).toBe(true);
  });

  it('starts read-only without a second switch', async () => {
    const { view, editor } = await start({ data: doc('one'), readOnly: true });

    expect(editor.readOnly.isEnabled).toBe(true);
    expect(editable(view.target)).toBe(0);
    expect(shown(view.target)).toBe('one');
  });

  it('leaves nothing on the page and in the console when it goes in the middle of the boot', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderComponent<BlokEditorProps>(BlokEditor, { tools, data: doc('one') });

    await Promise.resolve();
    view.destroy();
    await wait(300);
    expect(error).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-blok-interface="blok"]')).toHaveLength(0);
  });
});

describe('the host gets every edit', () => {
  it('an edit comes back through data without a second render', async () => {
    const host = switcher({ tools, oneSetter: true });
    const editor = await ready();
    const render = vi.spyOn(editor, 'render');

    await type('typed');
    await vi.waitFor(() => expect(host.text()).toBe('typed'), BOOT);
    await settle();
    expect(render).not.toHaveBeenCalled();
    expect(shown(host.target)).toBe('typed');
  });

  it.each([['at once', tools], ['slowly', slowTools]] as const)('an edit made right before the unmount, saved %s', async (_name, given) => {
    const host = switcher({ tools: given, oneSetter: true });

    await ready();
    await type('last words');
    host.hide();
    await vi.waitFor(() => expect(host.text()).toBe('last words'), BOOT);
    expect(host.saves).toEqual([['A', 'last words']]);
    expect(host.target.textContent).toBe('');
  });

  it.each([['at once', tools], ['slowly', slowTools]] as const)('a new editor for the same document shows the last edit, saved %s', async (_name, given) => {
    const host = switcher({ tools: given, oneSetter: true });
    const first = await ready();

    await type('A typed');
    host.recreate();
    await ready(first);
    await vi.waitFor(() => expect(shown(host.target)).toBe('A typed'), BOOT);
    expect(host.target.querySelectorAll('[data-blok-interface="blok"]')).toHaveLength(1);
  });
});

describe.each([['at once', tools], ['slowly', slowTools]] as const)('another document, with the last edit saved %s', (_name, given) => {
  it('goes to the place it is from, by the key in the save', async () => {
    const host = switcher({ tools: given, oneSetter: false });
    const first = await ready();

    await type('A typed');
    host.open('B');
    await ready(first);
    await vi.waitFor(() => expect(host.saves).toContainEqual(['A', 'A typed']), BOOT);
    await wait(200);

    expect(host.saves.filter(([, text]) => text === 'A typed')).toEqual([['A', 'A typed']]);
    expect(host.texts()).toEqual({ A: 'A typed', B: 'B' });
    expect(shown(host.target)).toBe('B');
  });

  it('is never drawn over the next document when the host has one setter', async () => {
    const host = switcher({ tools: given, oneSetter: true });
    const first = await ready();

    await type('A typed');
    host.open('B');
    await ready(first);
    await vi.waitFor(() => expect(host.saves).toContainEqual(['A', 'A typed']), BOOT);
    await wait(200);
    expect(shown(host.target)).toBe('B');

    await type('B typed');
    await vi.waitFor(() => expect(host.text()).toBe('B typed'), BOOT);
    expect(shown(host.target)).toBe('B typed');
  });
});

describe('createBlok and useBlocks with the real core', () => {
  it('follow the editor through a recreate', async () => {
    const key = solid.cell(1);
    const { target } = renderView(() =>
      solid.component(() => {
        const editor = createBlok(() => ({ tools, data: doc('x') }), () => key.get());
        const blocks = useBlocks(editor);

        return [
          el('p', {}, () => () => String(blocks.getBlocksCount())),
          solid.component(BlokContent, {
            get editor() {
              return editor();
            },
          }),
        ];
      }, {})
    );
    const count = (): string | null | undefined => target.querySelector('p')?.textContent;

    await vi.waitFor(() => expect(count()).toBe('1'), BOOT);
    key.set(2);
    solid.settle();
    expect(count()).toBe('0');
    await vi.waitFor(() => expect(count()).toBe('1'), BOOT);
    expect(target.querySelectorAll('[data-blok-interface="blok"]')).toHaveLength(1);
  });
});

describe('one editor, a place for each document', () => {
  it('shows the last edit when the host is back before the save lands', async () => {
    const gate: { isShut: boolean; waiting: Array<() => void> } = { isShut: false, waiting: [] };

    class GatedParagraph extends Paragraph {
      public override save(element: HTMLDivElement): ReturnType<Paragraph['save']> {
        const saved = super.save(element);

        return gate.isShut
          ? (new Promise((resolve) => gate.waiting.push(() => resolve(saved))) as unknown as ReturnType<Paragraph['save']>)
          : saved;
      }
    }

    const docs = solid.cell<Record<string, OutputData>>({ A: doc('A'), B: doc('B') });
    const id = solid.cell('A');
    const onChange = vi.fn();
    const { target } = renderView(() =>
      solid.component(BlokEditor, {
        tools: { paragraph: GatedParagraph } as unknown as CreateBlokConfig['tools'],
        ref: takeRef,
        get data() {
          return docs.get()[id.get()];
        },
        onChange,
        onSave: (saved: OutputData) => docs.set({ ...solid.untrack(() => docs.get()), A: saved }),
      })
    );

    await ready();
    // `update` itself waits for a save, so the gate shuts after it.
    await type('A typed');
    gate.isShut = true;
    // The save starts right after `onChange`. Before it, `render` drops the edit.
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), BOOT);
    await vi.waitFor(() => expect(gate.waiting.length).toBeGreaterThan(0), BOOT);
    id.set('B');
    await settle();
    id.set('A');
    await settle();
    gate.isShut = false;
    gate.waiting.forEach((open) => open());

    await vi.waitFor(() => expect(textOf(solid.untrack(() => docs.get()).A)).toBe('A typed'), BOOT);
    // Until B is drawn, the typed text is still the old one on the screen.
    await wait(1000);
    await vi.waitFor(() => expect(shown(target)).toBe('A typed'), BOOT);
  });
});
