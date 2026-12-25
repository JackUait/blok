/** Rules core sets for a tool, kept by a React block. */
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockPortalHost } from '../../../packages/react/src/BlockPortalHost';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, createBlockPortalRegistry } from '../../../packages/react/src/block-portal-registry';
import { createReactBlock } from '../../../packages/react/src/createReactBlock';
import type { BlockToolConstructorOptions } from '@/types/tools';

type Rows = { rows: Array<{ text: string }>; note: string };

const mounted = vi.fn();
const dispatchChange = vi.fn();
const setup = (extra: Partial<BlockToolConstructorOptions> = {}): BlockToolConstructorOptions => {
  const registry = createBlockPortalRegistry();

  render(<BlockPortalHost registry={registry} />);

  return {
    data: {},
    block: { id: 'b1', dispatchChange, getChildren: () => [] } as unknown as BlockToolConstructorOptions['block'],
    api: { blocks: { isPointerDragActive: false } } as unknown as BlockToolConstructorOptions['api'],
    config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
    readOnly: false,
    ...extra,
  };
};

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Cmd/Ctrl+Enter', () => {
  const key = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });

  it('does not reach onNavigationEnter in read-only: that hook opens an editor', () => {
    const onNavigationEnter = vi.fn(() => true);
    const Tool = createReactBlock({ type: 'x', propSchema: {}, component: () => null, onNavigationEnter });
    const tool = new Tool(setup({ readOnly: true }));

    expect(tool.onNavigationActivate(key)).toBe(false);
    expect(onNavigationEnter).not.toHaveBeenCalled();

    act(() => tool.setReadOnly(false));
    expect(tool.onNavigationActivate(key)).toBe(true);

    act(() => tool.setReadOnly(true));
    expect(tool.onNavigationActivate(key)).toBe(false);
  });

  it('reaches an own onNavigationActivate in read-only', () => {
    const Tool = createReactBlock({ type: 'x', propSchema: {}, component: () => null, onNavigationActivate: () => true });

    expect(new Tool(setup({ readOnly: true })).onNavigationActivate(key)).toBe(true);
  });
});

describe('a probe block', () => {
  it('draws no component, since core only reads its data', () => {
    const Drawn = (): null => {
      useEffect(() => {
        mounted();
      }, []);

      return null;
    };
    const Tool = createReactBlock({ type: 'x', propSchema: { note: { default: 'n' } }, component: Drawn });
    const tool = new Tool(setup({ origin: 'probe' }));

    act(() => {
      tool.render();
    });

    expect(mounted).not.toHaveBeenCalled();
    expect(tool.save()).toEqual({ note: 'n' });
  });
});

describe('commit', () => {
  type Live = { data: Readonly<Rows>; commit: (patch: Partial<Rows>) => void };
  const build = (data: Partial<Rows> = {}): {
    tool: { save(): unknown; setData(data: Record<string, unknown>): Promise<boolean> };
    shown: () => Readonly<Rows>;
    commit: (patch: Partial<Rows>) => void;
  } => {
    const live: Live = { data: { rows: [], note: '' }, commit: () => undefined };
    const Tool = createReactBlock<Rows>({
      type: 'x',
      propSchema: { rows: { default: [] }, note: { default: '' } },
      component: (props) => {
        live.data = props.data;
        live.commit = props.commit;

        return null;
      },
    });
    const tool = new Tool(setup({ data }));

    act(() => {
      tool.render();
    });

    return { tool, shown: () => live.data, commit: (patch) => act(() => live.commit(patch)) };
  };

  it('sees an array the caller edits in place and commits again', () => {
    const { tool, commit } = build();
    const rows = [{ text: 'a' }];

    commit({ rows });
    rows[0].text = 'b';
    rows.push({ text: 'c' });
    expect(tool.save()).toEqual({ rows: [{ text: 'a' }], note: '' });

    commit({ rows });

    expect(tool.save()).toEqual({ rows: [{ text: 'b' }, { text: 'c' }], note: '' });
    expect(dispatchChange).toHaveBeenCalledTimes(2);
  });

  it('sees rows of the data prop edited in place', () => {
    const { tool, shown, commit } = build({ rows: [{ text: 'a' }] });
    const { rows } = shown();

    rows[0].text = 'b';
    expect(tool.save()).toEqual({ rows: [{ text: 'a' }], note: '' });
    commit({ rows });

    expect(tool.save()).toEqual({ rows: [{ text: 'b' }], note: '' });
    expect(dispatchChange).toHaveBeenCalledTimes(1);
  });

  it('gives the component the very objects it committed', () => {
    const { shown, commit } = build();
    const item = { text: 'a' };

    commit({ rows: [item] });

    expect(shown().rows).toHaveLength(1);
    expect(shown().rows[0]).toBe(item);
  });

  it('keeps the rows of the document and of setData that are committed back', async () => {
    const { tool, shown, commit } = build({ rows: [{ text: 'a' }] });
    const [first] = shown().rows;

    commit({ rows: [...shown().rows, { text: 'b' }] });
    expect(shown().rows[0]).toBe(first);

    await act(async () => {
      await tool.setData({ rows: [{ text: 'c' }], note: '' });
    });
    const [undone] = shown().rows;

    commit({ rows: [...shown().rows, { text: 'd' }] });
    expect(shown().rows).toHaveLength(2);
    expect(shown().rows[0]).toBe(undone);
  });

  it('lets setData take back an edit in place that was not committed', async () => {
    const { tool, shown } = build({ rows: [{ text: 'a' }] });

    shown().rows[0].text = 'b';
    await act(async () => {
      await tool.setData({ rows: [{ text: 'a' }], note: '' });
    });

    expect(shown().rows).toEqual([{ text: 'a' }]);
  });

  it('passes a File through', () => {
    const { tool, commit } = build();
    const file = new File(['x'], 'x.txt');

    commit({ note: file as unknown as string });

    expect((tool.save() as Rows).note).toBe(file);
  });
});
