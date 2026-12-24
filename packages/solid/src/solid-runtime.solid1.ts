/** Solid 1. The build writes `solid-js` for `solid-js-1`. The twin of `solid-runtime.ts`. */
import {
  $PROXY,
  createComponent,
  createContext,
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  ErrorBoundary,
  getOwner,
  mapArray,
  mergeProps,
  onCleanup,
  onMount,
  runWithOwner,
  splitProps,
  Suspense,
  untrack,
  useContext,
} from 'solid-js-1';
import type { JSX, Owner } from 'solid-js-1';
import { Dynamic, insert, isServer } from 'solid-js-1/web';
import type { MountedRoot, Scope, SolidRuntime } from './runtime-contract';

type Props = Record<PropertyKey, unknown>;
type AnyComponent = (props: Props) => JSX.Element;

const dynamicTag = Dynamic as unknown as AnyComponent;

/** One function for Solid 1, where a read in `run` would be tracked too. */
const split =
  <T>(read: () => T, run: (value: T) => void | (() => void)) =>
  (): void => {
    const value = read();
    const stop = untrack(() => run(value));

    if (typeof stop === 'function') {
      onCleanup(stop);
    }
  };

const callRef = (ref: unknown, value: unknown): void => {
  if (Array.isArray(ref)) {
    ref.forEach((item) => callRef(item, value));
  } else if (typeof ref === 'function') {
    (ref as (given: unknown) => void)(value);
  }
};

const tagged = (component: string, props: WeakKey): JSX.Element =>
  createComponent(dynamicTag, mergeProps(props as Props, { component }));

export const solid: SolidRuntime = {
  isServer,
  cell: <T>(value: T) => {
    // Boxed: Solid calls a function it is given.
    const [read, write] = createSignal({ value }, { equals: (before, after) => Object.is(before.value, after.value) });

    return { get: () => read().value, set: (next: T) => void write({ value: next }) };
  },
  memo: (read) => createMemo(read),
  effect: (read, run) => createEffect(split(read, run)),
  syncEffect: (read, run) => createRenderEffect(split(read, run)),
  // `onMount` drops the cleanup it is given.
  ready: (run) => onMount(split(() => undefined, run)),
  untrack: (read) => untrack(read),
  // The parameter is needed: a callback without one gets no parent, and loses the contexts.
  scope: () => createRoot((_dispose) => getOwner()) as unknown as Scope,
  component: (type, props) => createComponent(type as AnyComponent, props as Props),
  context: <T>(name: string) => {
    const context = createContext<T | null>(null, { name });

    return {
      provide: (value: T, children: () => unknown) =>
        createComponent(context.Provider, {
          value,
          get children() {
            return children() as JSX.Element;
          },
        }),
      use: () => useContext(context),
    };
  },
  div: (attributes, ref) => tagged('div', ref === undefined ? attributes : mergeProps(attributes as Props, { ref })),
  element: tagged,
  omit: (props, keys) => splitProps(props as Props, keys)[1],
  giveRef: (ref, value) => untrack(() => callRef(ref, value)),
  // `$PROXY in value` is also true for the object behind a store. Only the proxy answers with itself.
  isStore: (value) => Reflect.get(value as Props, $PROXY) === value,
  mapList: (list, map) => createMemo(mapArray(list, (item) => map(item))),
  // A write is in the DOM at once here, unless an effect or a batch is running.
  settle: () => undefined,
  drain: (landed) => untrack(landed),
  later: (write) => write(),
  mountRoot: (scope, host, view, onError): MountedRoot => {
    const root: { dispose: (() => void) | null; reset: (() => void) | null } = { dispose: null, reset: null };

    runWithOwner(scope as unknown as Owner | null, () =>
      createRoot((dispose) => {
        root.dispose = dispose;
        insert(
          host,
          createComponent(ErrorBoundary, {
            fallback: (error: unknown, reset: () => void) => {
              root.reset = reset;
              onError(error);

              return null;
            },
            get children() {
              return createComponent(Suspense, {
                get children() {
                  return view() as JSX.Element;
                },
              });
            },
          })
        );
      })
    );

    return {
      update: (write) => {
        // Taken before the write: a tree that this very write breaks is not drawn twice.
        const { reset } = root;

        root.reset = null;
        write();
        reset?.();
      },
      dispose: () => {
        const { dispose } = root;

        root.dispose = null;
        if (dispose === null) {
          return;
        }
        try {
          dispose();
        } catch (error) {
          onError(error);
        }
        // Solid leaves the DOM of a root in place.
        host.replaceChildren();
      },
    };
  },
};
