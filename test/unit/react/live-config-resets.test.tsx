/** A config prop that is taken away, simplified or added after mount. */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blokRegistry, lastBlok, type MockBlokInstance } from '../vue/mock-blok';

vi.mock('../../../src/blok', async () => await import('../vue/mock-blok'));

import { BlokEditor, type BlokEditorProps } from '../../../packages/react/src/BlokEditor';
import { BlokProvider } from '../../../packages/react/src/provide-blok';

const boot = async (): Promise<MockBlokInstance> => {
  await waitFor(() => expect(blokRegistry.instances.length).toBeGreaterThan(0));
  const editor = lastBlok();

  await act(async () => {
    editor.resolveReady();
    await Promise.resolve();
  });

  return editor;
};

/** Calls a config callback the way core does. */
const callFromCore = (editor: MockBlokInstance, key: string, ...args: unknown[]): unknown => {
  const callback = editor.config[key];

  if (typeof callback !== 'function') {
    throw new Error(`${key} is not on the editor config`);
  }

  return Reflect.apply(callback, undefined, args) as unknown;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  blokRegistry.reset();
  vi.restoreAllMocks();
});

describe('readOnly', () => {
  it.each<[string, BlokEditorProps['readOnly'], boolean]>([
    ['true', true, true],
    ['false', false, false],
    ['nothing', undefined, false],
  ])('shows the controls again when {hideControls: true} becomes %s', async (_name, next, enabled) => {
    const view = render(<BlokEditor readOnly={{ hideControls: true }} />);
    const editor = await boot();

    editor.readOnly.set.mockClear();
    view.rerender(<BlokEditor readOnly={next} />);

    expect(editor.readOnly.set.mock.calls).toEqual([[enabled, { hideControls: false }]]);
  });

  it('passes no options for a prop that never hid the controls', async () => {
    const view = render(<BlokEditor readOnly />);
    const editor = await boot();

    view.rerender(<BlokEditor readOnly={false} />);

    expect(editor.readOnly.set.mock.calls).toEqual([[true], [false]]);
  });
});

describe('hideToolbar', () => {
  it('shows the toolbar again when the prop is taken away', async () => {
    const view = render(<BlokEditor hideToolbar />);
    const editor = await boot();

    editor.toolbar.setHidden.mockClear();
    view.rerender(<BlokEditor />);

    expect(editor.toolbar.setHidden.mock.calls).toEqual([[false]]);
  });

  it('is not touched when the prop was never set', async () => {
    const view = render(<BlokEditor />);
    const editor = await boot();

    view.rerender(<BlokEditor theme="dark" />);

    expect(editor.toolbar.setHidden).not.toHaveBeenCalled();
  });

  it('is not touched in the editor a new document gets after the prop was taken away', async () => {
    const view = render(<BlokEditor hideToolbar deps={[1]} />);

    await boot();
    view.rerender(<BlokEditor deps={[2]} />);
    await waitFor(() => expect(blokRegistry.instances).toHaveLength(2));
    const second = await boot();

    expect(second.toolbar.setHidden).not.toHaveBeenCalled();
  });
});

describe('notifier', () => {
  it('calls the function from the latest render', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<BlokEditor notifier={first} />);
    const editor = await boot();

    view.rerender(<BlokEditor notifier={second} />);
    callFromCore(editor, 'notifier', { message: 'x' });

    expect(second).toHaveBeenCalledWith({ message: 'x' });
    expect(first).not.toHaveBeenCalled();
  });

  it('keeps the last function when the prop is taken away, or the message would be lost', async () => {
    const first = vi.fn();
    const last = vi.fn();
    const view = render(<BlokEditor notifier={first} />);
    const editor = await boot();

    view.rerender(<BlokEditor notifier={last} />);
    view.rerender(<BlokEditor />);
    callFromCore(editor, 'notifier', { message: 'x' });

    expect(last).toHaveBeenCalledWith({ message: 'x' });
    expect(first).not.toHaveBeenCalled();
  });

  // Core shows its own toast only when there is none.
  it('stays off the config when the prop is omitted', async () => {
    render(<BlokEditor />);

    expect((await boot()).config.notifier).toBeUndefined();
  });
});

describe('a callback added after mount', () => {
  it('onError runs', async () => {
    const onError = vi.fn();
    const view = render(<BlokEditor />);
    const editor = await boot();
    const error = new Error('x');

    view.rerender(<BlokEditor onError={onError} />);
    callFromCore(editor, 'onError', error, { source: 'save' });

    expect(onError).toHaveBeenCalledWith(error, { source: 'save' });
  });

  it('onImageFailure runs, and its answer reaches core', async () => {
    const onImageFailure = vi.fn(() => false);
    const view = render(<BlokEditor />);
    const editor = await boot();

    // Core shows its own notice for undefined.
    expect(callFromCore(editor, 'onImageFailure', { reason: 'fail', failures: [] })).toBeUndefined();
    view.rerender(<BlokEditor onImageFailure={onImageFailure} />);

    expect(callFromCore(editor, 'onImageFailure', { reason: 'fail', failures: [] })).toBe(false);
  });
});

describe('locale beside the i18n of BlokProvider', () => {
  const defaults = { i18n: { locale: 'en', messages: { 'a.b': 'Shared' } } };

  it('keeps the shared messages', async () => {
    render(<BlokProvider defaults={defaults}><BlokEditor locale="fr" /></BlokProvider>);

    expect((await boot()).config.i18n).toEqual({ locale: 'fr', messages: { 'a.b': 'Shared' } });
  });

  it('lets an own i18n replace the shared one', async () => {
    render(<BlokProvider defaults={defaults}><BlokEditor locale="fr" i18n={{ direction: 'rtl' }} /></BlokProvider>);

    expect((await boot()).config.i18n).toEqual({ locale: 'fr', direction: 'rtl' });
  });
});

describe('a data change that core refuses', () => {
  it('is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('bad block');
    const view = render(<BlokEditor data={{ blocks: [] }} />);
    const editor = await boot();

    editor.render.mockRejectedValue(failure);
    view.rerender(<BlokEditor data={{ blocks: [{ id: 'a', type: 'nope', data: {} }] }} />);

    await waitFor(() => expect(log).toHaveBeenCalledWith('[Blok] Rendering `data` failed.', failure));
  });

  it('is not logged when the editor was closed meanwhile', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = render(<BlokEditor data={{ blocks: [] }} />);
    const editor = await boot();
    const pending: { fail: (error: Error) => void } = { fail: () => undefined };

    editor.render.mockImplementation(() => new Promise((_resolve, reject) => {
      pending.fail = reject;
    }));
    view.rerender(<BlokEditor data={{ blocks: [{ id: 'a', type: 'b', data: {} }] }} />);
    await waitFor(() => expect(editor.render).toHaveBeenCalledTimes(1));
    view.unmount();
    await waitFor(() => expect(editor.destroy).toHaveBeenCalled());
    pending.fail(new Error('destroyed'));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(log).not.toHaveBeenCalled();
  });
});

describe('tool options written beside class', () => {
  class Tool {
    public render(): HTMLElement {
      return document.createElement('div');
    }

    public save(): Record<string, never> {
      return {};
    }
  }

  const optionsFor = async <Options extends Record<string, unknown>>(options: Options): Promise<Options> => {
    render(<BlokEditor tools={{ t: { class: Tool, ...options } } as BlokEditorProps['tools']} />);

    return ((await boot()).config.tools as { t: Options }).t;
  };

  it('hands the tool the object of the host when it holds no function', async () => {
    const cache = { n: 0, list: ['a'] };

    expect((await optionsFor({ cache })).cache).toBe(cache);
  });

  it('keeps a getter live', async () => {
    const session = { token: 'old' };
    const auth = {
      get token(): string {
        return session.token;
      },
    };
    const options = await optionsFor({ auth });

    session.token = 'new';

    expect(options.auth.token).toBe('new');
  });

  it('keeps the values beside a function shared with the host', async () => {
    const session = { token: 'old' };
    const list = ['a'];
    const store = {
      n: 0,
      list,
      get token(): string {
        return session.token;
      },
      add(): void {
        this.n += 1;
      },
    };
    const options = await optionsFor({ store });

    store.n = 5;
    session.token = 'new';
    expect(options.store.n).toBe(5);
    expect(options.store.token).toBe('new');
    expect(options.store.list).toBe(list);

    options.store.add();
    expect(store.n).toBe(6);
  });
});
