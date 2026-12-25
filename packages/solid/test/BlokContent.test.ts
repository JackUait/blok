import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlockEntry, createBlockRegistry, type EntryComponent } from '../src/block-registry';
import { BlokContent } from '../src/BlokContent';
import { setHolder } from '../src/holder-map';
import { getRegistry, setRegistry } from '../src/registry-map';
import type { BlokContentProps } from '../src/types';
import { cleanup, renderComponent, settle } from './fixtures/harness';
import { boot, InstanceProbe } from './fixtures/hosts';
import { bloks, lastBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

type Props = BlokContentProps & Record<string, unknown>;

const makeEditor = (): { editor: Blok; holder: HTMLDivElement; scrollToBlock: ReturnType<typeof vi.fn> } => {
  const holder = document.createElement('div');
  const scrollToBlock = vi.fn();
  const editor = { blocks: { scrollToBlock } } as unknown as Blok;

  setHolder(editor, holder);
  setRegistry(editor, createBlockRegistry());

  return { editor, holder, scrollToBlock };
};

const show = (props: Props): ReturnType<typeof renderComponent<Props>> => renderComponent<Props>(BlokContent, props);

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  window.location.hash = '';
  vi.restoreAllMocks();
});

describe('BlokContent', () => {
  it('is an empty div for a null editor, with its attributes, and gives the div to the ref', () => {
    const refs: Element[] = [];
    const { target } = show({ editor: null, id: 'x', 'data-blok-testid': 'y', ref: (element: HTMLDivElement) => void refs.push(element) });
    const div = target.firstElementChild;

    expect([div?.tagName, div?.id, div?.getAttribute('data-blok-testid'), div?.childNodes.length]).toEqual(['DIV', 'x', 'y', 0]);
    expect(refs).toEqual([div]);
  });

  it('takes the holder, swaps it, and lets it go', async () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = show({ editor: one.editor });
    const container = view.target.firstElementChild;

    expect(Array.from(container?.children ?? [])).toEqual([one.holder]);
    view.set({ editor: two.editor });
    expect(Array.from(container?.children ?? [])).toEqual([two.holder]);
    view.set({ editor: null });
    expect(container?.children).toHaveLength(0);
    view.set({ editor: one.editor });
    view.destroy();
    await settle();
    expect(one.holder.parentElement).toBeNull();
  });

  it('stays put when another prop changes', () => {
    const { editor, holder } = makeEditor();
    const view = show({ editor, class: 'a', children: 'one' });
    const remove = vi.spyOn(holder, 'remove');

    view.set({ class: 'b', children: 'two' });
    expect(remove).not.toHaveBeenCalled();
    expect(holder.isConnected).toBe(true);
    expect(view.target.textContent).toBe('');
  });

  it('leaves a holder that another container took', async () => {
    const { editor, holder } = makeEditor();
    const first = show({ editor });
    const second = show({ editor });

    first.destroy();
    await settle();
    expect(holder.parentElement).toBe(second.target.firstElementChild);
  });

  it('does not throw for an editor it knows nothing about', () => {
    expect(() => show({ editor: { blocks: {} } as unknown as Blok })).not.toThrow();
  });

  it('scrolls to the URL hash once the holder is in the page, once per editor', () => {
    window.location.hash = '#block%201';
    const { editor, holder, scrollToBlock } = makeEditor();

    scrollToBlock.mockImplementation(() => expect(holder.isConnected).toBe(true));
    const view = show({ editor });

    expect(scrollToBlock.mock.calls).toEqual([['block 1']]);
    view.set({ editor: null });
    view.set({ editor });
    expect(scrollToBlock).toHaveBeenCalledTimes(1);
  });

  it('passes a broken hash on as it is, and does nothing without one', () => {
    const plain = makeEditor();

    show({ editor: plain.editor });
    expect(plain.scrollToBlock).not.toHaveBeenCalled();

    window.location.hash = '#%ZZ';
    const broken = makeEditor();

    show({ editor: broken.editor });
    expect(broken.scrollToBlock).toHaveBeenCalledWith('%ZZ');
  });
});

describe('block components', () => {
  const start = async () => {
    const editors: (Blok | null)[] = [];
    const view = await boot({}, { theme: 'host' });
    const blok = lastBlok();
    const hostEl = document.createElement('div');

    (blok.config.holder as HTMLElement).appendChild(hostEl);
    getRegistry(blok)?.register(
      'a',
      new BlockEntry({
        hostEl,
        component: InstanceProbe as EntryComponent,
        props: { onEditor: (editor: Blok | null) => editors.push(editor) },
      })
    );
    blok.resolveReady();
    await settle();

    return { view, blok, hostEl, editors };
  };

  it('see the host contexts and their own editor', async () => {
    const { blok, hostEl, view, editors } = await start();

    expect(view.target.contains(hostEl)).toBe(true);
    expect(hostEl.textContent).toBe('host ready');
    expect(editors).toEqual([blok]);
  });

  it('go when the editor is hidden and come back when it is shown', async () => {
    const { view, hostEl } = await start();

    view.set({ shown: false });
    await settle();
    expect(hostEl.textContent).toBe('');
    expect(bloks.records[0].destroyed).toBe(0);
    view.set({ shown: true });
    await settle();
    expect(hostEl.textContent).toBe('host ready');
  });

  it('go when the host unmounts', async () => {
    const { view, hostEl } = await start();

    view.destroy();
    await settle();
    expect(hostEl.textContent).toBe('');
  });
});

describe('useBlokInstance', () => {
  it('is null outside an editor', () => {
    const { target } = renderComponent(InstanceProbe, {});

    expect(target.textContent).toBe('none none');
  });
});
