import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlokTitle } from '../src/BlokTitle';
import type { BlokTitleProps } from '../src/types';
import { cleanup, renderComponent, settle } from './fixtures/harness';
import { MockBlok } from './fixtures/mock-blok';

const makeEditor = (): { mock: MockBlok; editor: Blok } => {
  const mock = new MockBlok({});

  return { mock, editor: mock as unknown as Blok };
};

const show = (props: BlokTitleProps): ReturnType<typeof renderComponent<BlokTitleProps>> => renderComponent<BlokTitleProps>(BlokTitle, props);

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('BlokTitle', () => {
  it('is an empty div for a null editor, with its attributes, and gives the div to the ref', () => {
    const refs: Element[] = [];
    const { target } = show({ editor: null, class: 'title', ref: (element: HTMLDivElement) => void refs.push(element) });
    const div = target.firstElementChild;

    expect([div?.tagName, div?.className, div?.childNodes.length]).toEqual(['DIV', 'title', 0]);
    expect(refs).toEqual([div]);
  });

  it('moves the title in, to a new editor, and back', async () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = show({ editor: one.editor });
    const host = view.target.firstElementChild;

    expect(one.mock.title.mount.mock.calls).toEqual([[host]]);
    view.set({ editor: two.editor });
    expect(one.mock.title.mount).toHaveBeenLastCalledWith(null);
    expect(two.mock.title.mount).toHaveBeenLastCalledWith(host);
    view.destroy();
    await settle();
    expect(two.mock.title.mount).toHaveBeenLastCalledWith(null);
  });

  it('stays put when another prop changes', () => {
    const { mock, editor } = makeEditor();
    const view = show({ editor, class: 'a' });

    view.set({ class: 'b' });
    expect(mock.title.mount).toHaveBeenCalledTimes(1);
  });

  it('survives an editor that was destroyed first', async () => {
    const { mock, editor } = makeEditor();
    const view = show({ editor });

    mock.destroy();
    expect(() => view.destroy()).not.toThrow();
    await settle();
  });
});
