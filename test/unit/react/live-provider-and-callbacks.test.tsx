/**
 * What a host may change without a recreate: callbacks passed straight to core,
 * and the config of an inline tool. Plus how a provider and a prop combine.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blokRegistry } from '../vue/mock-blok';

vi.mock('../../../src/blok', async () => await import('../vue/mock-blok'));

import { BlokEditor, type BlokEditorProps } from '../../../packages/react/src/BlokEditor';
import { createReactInlineTool } from '../../../packages/react/src/createReactInlineTool';
import { BlokProvider } from '../../../packages/react/src/provide-blok';

const boot = async (): Promise<Record<string, unknown>> => {
  await waitFor(() => expect(blokRegistry.instances).toHaveLength(1));
  const editor = blokRegistry.instances[0];

  await act(async () => {
    editor.resolveReady();
    await Promise.resolve();
  });

  return editor.config;
};

/** Calls a config callback the way core does. */
const callFromCore = (config: Record<string, unknown>, key: string, ...args: unknown[]): unknown => {
  const callback = config[key];

  if (typeof callback !== 'function') {
    throw new Error(`${key} is not on the editor config`);
  }

  return Reflect.apply(callback, undefined, args) as unknown;
};

const withCallback = (key: string, callback: unknown): BlokEditorProps => ({ [key]: callback });

afterEach(() => {
  cleanup();
  blokRegistry.reset();
  vi.restoreAllMocks();
});

describe('callbacks passed to core', () => {
  it.each([
    ['onThemeChange', ['dark']],
    ['onContrastChange', ['high']],
    ['onError', [new Error('x'), { source: 'save' }]],
    ['onBeforePaste', ['<b>x</b>']],
    ['onImageFailure', [{ reason: 'fail', failures: [] }]],
    ['resolveUser', ['user-1']],
  ])('%s calls the function from the latest render and returns its answer', async (key, args) => {
    const first = vi.fn(() => 'first');
    const second = vi.fn(() => 'second');
    const view = render(<BlokEditor {...withCallback(key, first)} />);
    const config = await boot();

    view.rerender(<BlokEditor {...withCallback(key, second)} />);
    const answer = callFromCore(config, key, ...args);

    expect(second).toHaveBeenCalledWith(...args);
    expect(first).not.toHaveBeenCalled();
    if (['onBeforePaste', 'onImageFailure', 'resolveUser'].includes(key)) {
      expect(answer).toBe('second');
    }
  });

  it.each(['onThemeChange', 'onContrastChange', 'onBeforePaste'])('%s added after mount is called', async (key) => {
    const late = vi.fn();
    const view = render(<BlokEditor />);
    const config = await boot();

    view.rerender(<BlokEditor {...withCallback(key, late)} />);
    callFromCore(config, key, 'x');

    expect(late).toHaveBeenCalledWith('x');
  });

  it('onBeforePaste taken away leaves the pasted HTML as it is', async () => {
    const view = render(<BlokEditor onBeforePaste={() => null} />);
    const config = await boot();

    view.rerender(<BlokEditor />);

    expect(callFromCore(config, 'onBeforePaste', '<b>x</b>')).toBe('<b>x</b>');
  });

  // Core changes behavior on these being set, so an omitted one must stay off the config.
  it.each(['onError', 'onImageFailure', 'resolveUser'])('leaves %s off the config when the prop is omitted', async (key) => {
    render(<BlokEditor />);

    expect((await boot())[key]).toBeUndefined();
  });
});

describe('migrations from BlokProvider and the prop', () => {
  it('merge by block type, and the prop wins', async () => {
    const shared = { a: vi.fn(), b: vi.fn() };
    const own = { b: vi.fn(), c: vi.fn() };

    render(<BlokProvider defaults={{ migrations: shared }}><BlokEditor migrations={own} /></BlokProvider>);

    expect((await boot()).migrations).toEqual({ a: shared.a, b: own.b, c: own.c });
  });
});

describe('inline tool config', () => {
  it('reaches a mounted inline tool component when it changes', async () => {
    const Tint = createReactInlineTool<{ color: string }>({
      type: 'tint',
      component: ({ config }) => <i data-testid="tint">{config.color}</i>,
    });
    const ui = (color: string): React.ReactElement => <BlokEditor tools={{ tint: { class: Tint, config: { color } } }} />;
    const view = render(ui('red'));
    const { tools } = (await boot()) as { tools: Record<string, { config: Record<string, unknown> }> };
    const api = {} as ConstructorParameters<typeof Tint>[0]['api'];
    const instance = new Tint({ api, config: tools.tint.config });

    await act(async () => {
      const menu = instance.render() as { icon?: unknown };

      if (menu.icon instanceof HTMLElement) {
        document.body.append(menu.icon);
      }
      await Promise.resolve();
    });
    expect(view.getByTestId('tint').textContent).toBe('red');

    view.rerender(ui('blue'));

    expect(view.getByTestId('tint').textContent).toBe('blue');
    act(() => instance.destroy?.());
  });
});
