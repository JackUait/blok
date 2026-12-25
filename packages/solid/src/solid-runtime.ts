/** Solid 2. The only file that imports it. `solid-runtime.solid1.ts` is the twin for Solid 1. */
import {
  $PROXY,
  createComponent,
  createContext,
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  deep,
  Errored,
  flush,
  getOwner,
  isHydrating,
  Loading,
  mapArray,
  merge,
  omit,
  onCleanup,
  onFlush,
  onSettled,
  runWithOwner,
  untrack,
  useContext,
} from 'solid-js';
import type { Element as SolidElement, Owner } from 'solid-js';
import { dynamic, insert, isServer, registerDelegatedContainer, unregisterDelegatedContainer } from '@solidjs/web';
import { isPlainObject } from './copy-object';
import type { MountedRoot, Scope, SolidRuntime } from './runtime-contract';

type Props = Record<PropertyKey, unknown>;
type AnyComponent = (props: Props) => SolidElement;

const hasGetter = (value: unknown): boolean =>
  (Array.isArray(value) || isPlainObject(value)) &&
  Object.keys(value).some((key) => {
    const held = Object.getOwnPropertyDescriptor(value, key);

    return held?.get !== undefined || hasGetter(held?.value);
  });

/** A plain copy that tracks each key. */
const copyByKey = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || !($PROXY in value)) {
    return value;
  }

  return Array.isArray(value)
    ? value.map(copyByKey)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyByKey(item)]));
};

/** How deep we are in effects of our own. `flush()` there does nothing and warns in the console of the host. */
const running = { depth: 0 };

/** Untracked: host callbacks run in here, and Solid would warn about each signal they read. */
const asOwn = <Args extends unknown[], R>(run: (...args: Args) => R): ((...args: Args) => R) => (...args) => {
  running.depth += 1;
  try {
    return untrack(() => run(...args));
  } finally {
    running.depth -= 1;
  }
};

/** Our effect callback, and the cleanup it returns. */
const asEffect = <Args extends unknown[]>(run: (...args: Args) => void | (() => void)): ((...args: Args) => void | (() => void)) =>
  asOwn((...args) => {
    const stop = run(...args);

    return typeof stop === 'function' ? asOwn(stop) : undefined;
  });

const flushHost = (): void => {
  // Under an owner Solid is at work already, and `flush()` may throw.
  if (running.depth > 0 || getOwner() !== null) {
    return;
  }
  // A signal of its own: it can be seen only if Solid did flush.
  const [flushed, mark] = createSignal(false);

  mark(true);
  try {
    flush();
  } catch (error) {
    // Not flushed: we were called from an `action`, and Solid refused. The host
    // did nothing wrong. Else the error is the host's, and must not get lost.
    if (untrack(flushed)) {
      reportError(error);
    }
  }
};

// One element factory per tag: a new one each time would be a new component.
const tags = new Map<string, AnyComponent>();

const tagComponent = (tag: string): AnyComponent => {
  const known = tags.get(tag);

  if (known !== undefined) {
    return known;
  }
  const made = dynamic(() => tag, { static: true }) as unknown as AnyComponent;

  tags.set(tag, made);

  return made;
};

/** Solid writes these as properties, and there an empty string is false. */
const STATE_ATTRIBUTES: ReadonlySet<string> = new Set(['checked', 'selected', 'muted']);

const rootOwner = (): Owner | null => createRoot((_dispose) => getOwner());

/**
 * Parent of the roots without a scope: Solid refuses a root with no owner inside
 * an effect. So it is made here, on import, and not on the first use.
 */
const detachedOwner = rootOwner();

/** Each waiting block has a timer, so not on every task. */
const NEXT_TRY_MS = 16;

const callRef = (ref: unknown, value: unknown): void => {
  if (Array.isArray(ref)) {
    ref.forEach((item) => callRef(item, value));
  } else if (typeof ref === 'function') {
    (ref as (given: unknown) => void)(value);
  }
};

export const solid: SolidRuntime = {
  isServer,
  cell: <T>(value: T) => {
    // Boxed: Solid calls a function it is given.
    const [read, write] = createSignal(
      { value },
      { equals: (before, after) => Object.is(before.value, after.value), ownedWrite: true }
    );

    return { get: () => read().value, set: (next: T) => void write({ value: next }) };
  },
  memo: (read) => createMemo(read),
  effect: (read, run) => createEffect(read, asEffect(run) as (value: unknown) => void),
  syncEffect: (read, run) => createRenderEffect(read, asEffect(run) as (value: unknown) => void),
  ready: (run) => onSettled(asEffect(run)),
  untrack: (read) => untrack(read),
  scope: () => rootOwner() as unknown as Scope,
  component: (type, props) => createComponent(type as AnyComponent, props as Props),
  context: <T>(name: string) => {
    const context = createContext<T | null>(null, { name });

    return {
      provide: (value: T, children: () => unknown) =>
        createComponent(context, {
          value,
          get children() {
            return children() as SolidElement;
          },
        }),
      use: () => useContext(context),
    };
  },
  div: (attributes, ref) =>
    createComponent(tagComponent('div'), ref === undefined ? (attributes as Props) : merge(attributes as Props, { ref })),
  element: (tag, props) => createComponent(tagComponent(tag), props as Props),
  markup: (tag, attributes, children) => {
    const props: Props = Object.fromEntries(
      Object.entries(attributes).map(([name, value]) => [name, value === '' && STATE_ATTRIBUTES.has(name) ? true : value])
    );

    return createComponent(
      tagComponent(tag),
      children === undefined ? props : Object.defineProperty(props, 'children', { enumerable: true, get: children })
    );
  },
  merge: (...sources) => merge(...(sources as Props[])),
  omit: (props, keys) => omit(props as Props, ...keys),
  giveRef: (ref, value) => {
    // No owner: a host may pass the setter of a signal, and Solid refuses a write under one.
    runWithOwner(null, () => untrack(() => callRef(ref, value)));
  },
  isStore: (value) => $PROXY in (value as Props),
  deep: (value) => {
    const plain: unknown = deep(value as Props);

    // `deep` leaves a getter of the host as it is, and does not track what it reads.
    return hasGetter(plain) ? copyByKey(value) : plain;
  },
  mapList: (list, map) => mapArray(list, (item) => map(item)),
  settle: flushHost,
  // No owner: a block may commit in its cleanup, and Solid warns about `onFlush` under one.
  later: (write) => runWithOwner(null, () => onFlush(write)),
  mountRoot: (scope, host, view, onError): MountedRoot => {
    const root: { dispose: (() => void) | null; drawAgain: (() => void) | null; ended: boolean } = {
      dispose: null,
      drawAgain: null,
      ended: false,
    };

    const draw = (dispose: () => void): void => {
      root.dispose = dispose;
      insert(
        host,
        createComponent(Errored, {
          fallback: (error, reset) => {
            const [attempt, setAttempt] = createSignal(0, { ownedWrite: true });

            root.drawAgain = () => void setAttempt((count) => count + 1);
            // Gone when the tree is well again.
            onCleanup(() => {
              root.drawAgain = null;
            });
            // In an effect: `reset` reads the new values only after they have landed.
            createEffect(attempt, asOwn(() => reset()), { defer: true });

            // A memo: a new try that fails brings another error to the same fallback.
            return createMemo(() => {
              onError(error());

              return null;
            }) as unknown as SolidElement;
          },
          get children() {
            return createComponent(Loading, {
              get children() {
                return view() as SolidElement;
              },
            });
          },
        })
      );
    };

    const mount = (wait: (again: () => void) => void): void => {
      if (root.ended) {
        return;
      }
      // A block drawn now would look for server HTML that is not there, and stay empty.
      if (isHydrating()) {
        // Then in tasks: a page can hydrate until its modules load, and microtasks alone would keep them out.
        // Not `onHydrationEnd`: it also waits for data that is still on its way.
        wait(() => mount((again) => void setTimeout(again, NEXT_TRY_MS)));

        return;
      }
      // Through null first: a block that adds a block runs under this very scope,
      // and Solid warns about a step up. Here it is right, the editor owns both.
      runWithOwner(null, () =>
        runWithOwner((scope as Owner | null) ?? detachedOwner, () => createRoot(draw))
      );
    };
    // Solid 2 hears `onClick` only under a root it knows. Core's holder may be outside of one.
    registerDelegatedContainer(host);
    mount(queueMicrotask);

    return {
      update: (write) => {
        const { drawAgain } = root;

        write();
        drawAgain?.();
      },
      dispose: () => {
        if (root.ended) {
          return;
        }
        root.ended = true;
        unregisterDelegatedContainer(host);
        try {
          root.dispose?.();
        } catch (error) {
          onError(error);
        }
        // Solid leaves the DOM of a root in place.
        host.replaceChildren();
      },
    };
  },
};
