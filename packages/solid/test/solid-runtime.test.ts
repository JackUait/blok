import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Solid from 'solid-js';
import { delegateEvents, render } from '@solidjs/web';
import type { MountedRoot, Scope } from '../src/runtime-contract';
import { solid } from '../src/solid-runtime';
import { takeDiagnostics } from './fixtures/diagnostics';
import { cleanup, hostEffect, isSolid2, provideTheme, renderView, settle, useTheme } from './fixtures/harness';
import { makeStore } from './fixtures/make-store';

const el = (tag: string, props: WeakKey = {}): unknown => solid.element(tag, props);

/** An app around one body, with the scope taken in that body. */
const appScope = (theme = 'dark'): Scope => {
  const taken: Scope[] = [];

  renderView(() =>
    provideTheme(theme, () => {
      taken.push(solid.scope());

      return null;
    })
  );

  return taken[0];
};

const makeHost = (parent: Element = document.body): HTMLElement => parent.appendChild(document.createElement('div'));

describe('the Solid runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is the browser build', () => {
    expect(solid.isServer).toBe(false);
  });

  it.runIf(isSolid2)('the tests hear a warning of Solid', () => {
    const cell = solid.cell(1);

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderView(() => solid.component(() => String(cell.get()), {}));

    expect(takeDiagnostics()).toEqual(['STRICT_READ_UNTRACKED']);
  });

  describe('cell', () => {
    it('stores a function and does not call it', () => {
      const first = vi.fn();
      const second = vi.fn();
      const cell = solid.cell(first);

      expect(cell.get()).toBe(first);
      cell.set(second);
      solid.settle();

      expect(cell.get()).toBe(second);
      expect(first).not.toHaveBeenCalled();
      expect(second).not.toHaveBeenCalled();
    });

    it('tells nobody about the same value', () => {
      const cell = solid.cell(Number.NaN);
      const runs = vi.fn();

      renderView(() => {
        solid.effect(() => cell.get(), runs);

        return null;
      });
      runs.mockClear();
      cell.set(Number.NaN);
      solid.settle();
      expect(runs).not.toHaveBeenCalled();
      cell.set(1);
      solid.settle();

      expect(runs).toHaveBeenCalledTimes(1);
    });

    it('may be written in a component body', () => {
      const cell = solid.cell('a');
      const { target } = renderView(() => {
        cell.set('b');

        return el('p', { get children() { return cell.get(); } });
      });

      solid.settle();

      expect(target.textContent).toBe('b');
    });
  });

  describe('memo and mapList', () => {
    it('runs a memo again only for what it read', () => {
      const [read, other] = [solid.cell(1), solid.cell(1)];
      const runs = vi.fn();
      const { target } = renderView(() => {
        const twice = solid.memo(() => {
          runs();
          solid.untrack(() => other.get());

          return read.get() * 2;
        });

        return el('p', { get children() { return twice(); } });
      });

      runs.mockClear();
      other.set(2);
      solid.settle();
      expect(runs).not.toHaveBeenCalled();
      read.set(4);
      solid.settle();

      expect(target.textContent).toBe('8');
    });

    it('maps each item once, by reference', () => {
      const [a, b, c] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
      const list = solid.cell([a, b]);
      const map = vi.fn((item: { id: string }) => item.id);
      const { target } = renderView(() => {
        const ids = solid.mapList(() => list.get(), map);

        return el('p', { get children() { return ids().join(); } });
      });

      list.set([b, c, a]);
      solid.settle();

      expect(target.textContent).toBe('b,c,a');
      expect(map).toHaveBeenCalledTimes(3);
    });
  });

  describe('effects', () => {
    it.each(['effect', 'syncEffect'] as const)('%s: tracks only the read, and cleans up before the next run and at the end', (kind) => {
      const [read, other] = [solid.cell('a'), solid.cell('x')];
      const log: string[] = [];
      const { destroy } = renderView(() => {
        solid[kind](() => read.get(), (value) => {
          log.push(`run ${value} ${other.get()}`);

          return () => log.push(`stop ${value}`);
        });

        return null;
      });

      other.set('y');
      solid.settle();
      read.set('b');
      solid.settle();
      destroy();
      solid.settle();

      expect(log).toEqual(['run a x', 'stop a', 'run b y', 'stop b']);
    });

    it('syncEffect runs before it returns', () => {
      const log: string[] = [];

      renderView(() => {
        solid.syncEffect(() => 1, () => {
          log.push('effect');
        });
        log.push('body');

        return null;
      });

      expect(log).toEqual(['effect', 'body']);
    });

    it('an effect may write a cell and settle, with no warning', async () => {
      const [read, written] = [solid.cell(0), solid.cell(0)];
      const { target } = renderView(() => {
        solid.effect(() => read.get(), (value) => {
          written.set(value);
          solid.settle();

          return () => solid.settle();
        });

        return el('p', { get children() { return written.get(); } });
      });

      read.set(3);
      await settle();

      expect(target.textContent).toBe('3');
      expect(takeDiagnostics()).toEqual([]);
    });

    it('ready runs once, with the DOM in place, and cleans up at the end', async () => {
      const log: string[] = [];
      const { target, destroy } = renderView(() => {
        solid.ready(() => {
          log.push(document.querySelector('p')?.isConnected === true ? 'in place' : 'too early');
          solid.settle();

          return () => {
            log.push('stop');
          };
        });

        return el('p');
      });

      await settle();
      expect(target.querySelector('p')).not.toBeNull();
      destroy();
      await settle();

      expect(log).toEqual(['in place', 'stop']);
    });
  });

  describe('contexts', () => {
    it('gives the nearest value, and null without a provider', () => {
      const context = solid.context<string>('letter');
      const seen: (string | null)[] = [];
      const see = (): unknown => {
        seen.push(context.use());

        return null;
      };

      renderView(() => [
        solid.component(see, {}),
        context.provide('a', () => [solid.component(see, {}), context.provide('b', () => solid.component(see, {}))]),
      ]);

      expect(seen).toEqual([null, 'a', 'b']);
    });
  });

  describe('elements', () => {
    it('draws a div with live attributes and hands it to the ref', () => {
      const title = solid.cell('one');
      const refs: HTMLElement[] = [];
      const { target } = renderView(() =>
        solid.div({ id: 'box', get title() { return title.get(); } }, (element) => refs.push(element))
      );
      const box = target.querySelector<HTMLElement>('#box');
      const foreign = document.createElement('b');

      box?.appendChild(foreign);
      title.set('two');
      solid.settle();

      expect(refs).toEqual([box]);
      expect(box?.title).toBe('two');
      expect(foreign.parentElement).toBe(box);
    });

    it('draws any tag, SVG too', () => {
      const { target } = renderView(() =>
        el('svg', { viewBox: '0 0 1 1', get children() { return el('path', { d: 'M0 0' }); } })
      );

      expect(target.querySelector('path')).toBeInstanceOf(SVGElement);
    });

    it('omit leaves out the keys and keeps the rest live', () => {
      const title = solid.cell('one');
      const source = { get title() { return title.get(); }, editor: 1, id: 'x' };
      const seen: Record<string, unknown>[] = [];

      renderView(() => {
        const rest = solid.omit(source, ['editor']);

        solid.effect(() => ({ ...rest }), (value) => {
          seen.push(value);
        });

        return null;
      });
      title.set('two');
      solid.settle();

      expect(seen).toEqual([{ title: 'one', id: 'x' }, { title: 'two', id: 'x' }]);
    });

    it('gives a ref to a function, to a list, and to nobody', () => {
      const [one, two] = [vi.fn(), vi.fn()];
      const [read, write] = Solid.createSignal<{ focus: boolean }>();
      const handle = { focus: true };

      renderView(() => {
        solid.giveRef(one, handle);
        solid.giveRef([[two, undefined]], handle);
        solid.giveRef(undefined, handle);
        // A plain signal: Solid 2 refuses to write it under an owner.
        solid.giveRef((value: { focus: boolean }) => write(value), handle);

        return null;
      });

      expect(one).toHaveBeenCalledExactlyOnceWith(handle);
      expect(two).toHaveBeenCalledExactlyOnceWith(handle);
      expect(read()).toBe(handle);
    });
  });

  describe('writes in the browser', () => {
    it('settle lands what the host wrote', () => {
      const [read, write] = Solid.createSignal('old');
      const { target } = renderView(() => el('p', { get children() { return read(); } }));

      write('new');
      solid.settle();

      expect(target.textContent).toBe('new');
    });

    it('settle in an effect draws when the effect ends', () => {
      const [go, cell] = [solid.cell(false), solid.cell('old')];
      const { target } = renderView(() => {
        solid.effect(() => go.get(), (on) => {
          if (on) {
            cell.set('new');
            solid.settle();
          }
        });

        return el('p', { get children() { return cell.get(); } });
      });

      go.set(true);
      solid.settle();

      expect(target.textContent).toBe('new');
    });

    it.runIf(isSolid2)('draws later, with no error, when Solid refuses to draw', async () => {
      const cell = solid.cell('old');
      const { target } = renderView(() => el('p', { get children() { return cell.get(); } }));
      const report = vi.fn();

      vi.stubGlobal('reportError', report);
      const save = Solid.action(function* () {
        cell.set('new');
        solid.settle();
        expect(target.textContent).toBe('old');
        yield Promise.resolve();
      });

      await save();
      await settle();

      expect(target.textContent).toBe('new');
      expect(report).not.toHaveBeenCalled();
    });

    it.runIf(isSolid2)('reports an error the host threw, and still draws', () => {
      const [read, write] = Solid.createSignal(0);
      const cell = solid.cell('old');
      const report = vi.fn();
      const thrown = { done: false };

      vi.stubGlobal('reportError', report);
      const { target } = renderView(() => {
        const gone = solid.memo(() => {
          Solid.onCleanup(() => {
            // Once: the unmount at the end must be able to finish.
            if (!thrown.done) {
              thrown.done = true;
              throw new Error('host cleanup');
            }
          });

          return read();
        });

        return [gone, el('p', { get children() { return cell.get(); } })];
      });

      write(1);
      cell.set('new');
      solid.settle();

      expect(target.querySelector('p')?.textContent).toBe('new');
      expect(report).toHaveBeenCalledExactlyOnceWith(new Error('host cleanup'));
    });

    it.runIf(isSolid2)('later writes past a fetch of the host', async () => {
      const [id, setId] = Solid.createSignal(0);
      const [plain, late] = [solid.cell('a'), solid.cell('a')];
      const answers: (() => void)[] = [];
      const { target } = renderView(() => [
        solid.component(Solid.Loading, {
          fallback: '-',
          get children() {
            return Solid.createMemo(() => {
              const now = id();

              return new Promise<string>((resolve) => answers.push(() => resolve(`v${now}`)));
            });
          },
        }),
        el('i', { get children() { return plain.get(); } }),
        el('b', { get children() { return late.get(); } }),
      ]);

      answers.shift()?.();
      await settle();
      setId(1);
      plain.set('held');
      solid.later(() => late.set('lands'));
      await settle();

      expect(target.querySelector('i')?.textContent).toBe('a');
      expect(target.querySelector('b')?.textContent).toBe('lands');
      answers.shift()?.();
      await settle();
      expect(target.textContent).toBe('v1heldlands');
    });

    it('later writes', async () => {
      const cell = solid.cell('old');
      const { target } = renderView(() => el('p', { get children() { return cell.get(); } }));

      solid.later(() => cell.set('new'));
      await settle();

      expect(target.textContent).toBe('new');
    });
  });

  describe('stores', () => {
    it('knows a store from the object behind it', () => {
      const source = { list: [{ a: 1 }] };
      const { store } = makeStore(source);

      expect(solid.isStore(store)).toBe(true);
      expect(solid.isStore(store.list)).toBe(true);
      expect(solid.isStore(source)).toBe(false);
      expect(solid.isStore({})).toBe(false);
      expect(solid.isStore(Object.freeze([]))).toBe(false);
    });
  });

  describe('mountRoot', () => {
    const onError = vi.fn();
    const mount = (scope: Scope | null, host: HTMLElement, view: () => unknown): MountedRoot =>
      solid.mountRoot(scope, host, view, onError);

    it('draws before it returns, with the contexts of the scope', () => {
      const scope = appScope();
      const host = makeHost();

      mount(scope, host, () => el('p', { children: useTheme() }));

      expect(host.innerHTML).toBe('<p>dark</p>');
    });

    it('draws before it returns inside effects and ready of the host too', async () => {
      const go = solid.cell(0);
      const seen: string[] = [];

      renderView(() =>
        provideTheme('dark', () => {
          const scope = solid.scope();
          const draw = (): void => {
            const host = makeHost();

            mount(scope, host, () => solid.component(() => el('p', { children: useTheme() }), {}));
            seen.push(host.textContent ?? '');
          };

          hostEffect(() => go.get(), draw);
          solid.syncEffect(() => go.get(), draw);
          solid.effect(() => go.get(), draw);
          solid.ready(draw);

          return null;
        })
      );
      await settle();
      go.set(1);
      await settle();

      expect(seen).toEqual(Array(7).fill('dark'));
    });

    it('draws without a scope, also inside an effect', () => {
      const host = makeHost();
      const inEffect = makeHost();

      mount(null, host, () => el('p', { children: String(useTheme()) }));
      renderView(() => {
        solid.effect(() => 1, () => {
          mount(null, inEffect, () => el('p', { children: String(useTheme()) }));
        });

        return null;
      });

      expect(host.textContent).toBe('null');
      expect(inEffect.textContent).toBe('null');
    });

    it('runs cleanups and empties the host on dispose', () => {
      const host = makeHost();
      const stopped = vi.fn();
      const root = mount(appScope(), host, () => {
        Solid.onCleanup(stopped);

        return el('p');
      });

      root.dispose();
      root.dispose();

      expect(stopped).toHaveBeenCalledTimes(1);
      expect(host.childNodes).toHaveLength(0);
    });

    it('survives a host that core emptied', () => {
      const host = makeHost();
      const cell = solid.cell('a');
      const root = mount(appScope(), host, () => el('p', { get children() { return cell.get(); } }));

      host.textContent = '';
      cell.set('b');
      solid.settle();

      expect(() => root.dispose()).not.toThrow();
      expect(onError).not.toHaveBeenCalled();
    });

    it('reports a cleanup that throws, and does not throw', async () => {
      const host = makeHost();
      const root = mount(appScope(), host, () => {
        Solid.onCleanup(() => {
          throw new Error('cleanup broke');
        });

        return el('p');
      });

      expect(() => root.dispose()).not.toThrow();
      await settle();

      expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('cleanup broke'));
      expect(host.childNodes).toHaveLength(0);
    });

    it('ends every component of a root when some of their cleanups throw', async () => {
      const host = makeHost();
      const n = solid.cell(0);
      const [run, stopped] = [vi.fn(), vi.fn()];
      const good = (): unknown => {
        solid.effect(() => n.get(), run);
        Solid.onCleanup(stopped);

        return el('p');
      };
      const bad = (): unknown => {
        Solid.onCleanup(stopped);
        Solid.onCleanup(() => {
          throw new Error('cleanup broke');
        });

        return null;
      };
      const root = mount(appScope(), host, () => [good, bad, good].map((part) => solid.component(part, {})));

      await settle();
      root.dispose();
      run.mockClear();
      n.set(1);
      await settle();

      expect(run).not.toHaveBeenCalled();
      expect(stopped).toHaveBeenCalledTimes(3);
      expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('cleanup broke'));
    });

    it('keeps an error in its own root, and draws again on an update, at once', () => {
      const [bad, healthy] = [makeHost(), makeHost()];
      const n = solid.cell(13);
      const scope = appScope();
      const root = mount(scope, bad, () =>
        solid.component(() => {
          // Untracked: a component that destructures its props does the same.
          const value = solid.untrack(() => n.get());

          if (value === 13) {
            throw new Error('unlucky');
          }

          return el('p', { children: value });
        }, {})
      );

      mount(scope, healthy, () => el('p', { get children() { return n.get(); } }));
      expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('unlucky'));
      expect(bad.textContent).toBe('');

      root.update(() => n.set(14));
      solid.settle();

      expect(healthy.textContent).toBe('14');
      expect(bad.textContent).toBe('14');
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('draws again after a second failure, also with the same error object', () => {
      const host = makeHost();
      const n = solid.cell(1);
      const always = new Error('same');
      const root = mount(appScope(), host, () =>
        solid.component(() => {
          if (solid.untrack(() => n.get()) < 3) {
            throw always;
          }

          return el('p');
        }, {})
      );

      root.update(() => n.set(2));
      solid.settle();
      expect(host.textContent).toBe('');
      root.update(() => n.set(3));
      solid.settle();

      expect(host.querySelector('p')).not.toBeNull();
    });

    it('draws again when the update comes from an effect of the host', async () => {
      const host = makeHost();
      const [go, n] = [solid.cell(false), solid.cell(13)];
      const root = mount(appScope(), host, () =>
        solid.component(() => {
          if (solid.untrack(() => n.get()) === 13) {
            throw new Error('unlucky');
          }

          return el('p');
        }, {})
      );

      renderView(() => {
        hostEffect(() => go.get(), (on) => {
          if (on) {
            root.update(() => n.set(14));
          }
        });

        return null;
      });
      go.set(true);
      await settle();

      expect(host.querySelector('p')).not.toBeNull();
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('catches an error in an effect of a block, and other roots go on', async () => {
      const [bad, healthy] = [makeHost(), makeHost()];
      const n = solid.cell(1);
      const scope = appScope();

      mount(scope, bad, () => {
        solid.effect(() => n.get(), (value) => {
          if (value === 2) {
            throw new Error('effect broke');
          }
        });

        return el('p');
      });
      mount(scope, healthy, () => el('p', { get children() { return n.get(); } }));
      n.set(2);
      await settle();
      n.set(3);
      await settle();

      expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('effect broke'));
      expect(healthy.textContent).toBe('3');
    });

    it('a healthy root keeps its elements on an update', () => {
      const host = makeHost();
      const root = mount(appScope(), host, () => el('p'));
      const before = host.firstElementChild;

      root.update(() => undefined);
      solid.settle();

      expect(host.firstElementChild).toBe(before);
    });

    it('hears clicks outside and inside the app, once', async () => {
      const outside = makeHost();
      const app = document.body.appendChild(document.createElement('main'));
      const click = vi.fn();

      delegateEvents(['click']);
      const dispose = render(() => {
        const scope = solid.scope();

        return solid.div({}, (element) => {
          queueMicrotask(() => mount(scope, makeHost(element), () => el('button', { onClick: () => void click('inside') })));
        }) as Node;
      }, app);

      mount(appScope(), outside, () => el('button', { onClick: () => void click('outside') }));
      await settle();
      outside.querySelector('button')?.click();
      app.querySelector('button')?.click();
      dispose();

      expect(click.mock.calls).toEqual([['outside'], ['inside']]);
    });
  });
});
