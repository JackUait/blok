/** Solid 1. The build writes `solid-js` for `solid-js-1`. The twin of `solid-runtime.ts`. */
import {
  $PROXY,
  $TRACK,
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
import { unwrap } from 'solid-js-1/store';
import { Dynamic, getNextElement, insert, isServer, spread } from 'solid-js-1/web';
import type { MountedRoot, Scope, SolidRuntime } from './runtime-contract';

type Props = Record<PropertyKey, unknown>;
type AnyComponent = (props: Props) => JSX.Element;

const isObject = (value: unknown): value is Props => typeof value === 'object' && value !== null;

/** `$PROXY in value` is also true for the object behind a store. Only the proxy answers with itself. */
const isStore = (value: WeakKey): boolean => Reflect.get(value, $PROXY) === value;

const deep = (value: unknown): unknown => {
  if (!isObject(value) || !isStore(value)) {
    return value;
  }
  // One signal for the object: it hears each write to a key of it.
  Reflect.get(value, $TRACK);

  const source = unwrap(value);
  const entries = Object.keys(source).map((key): [string, unknown] => {
    const held = Object.getOwnPropertyDescriptor(source, key);

    if (held?.get !== undefined) {
      return [key, deep(value[key])];
    }

    return [key, isObject(held?.value) ? deep(untrack(() => value[key])) : held?.value];
  });

  return Array.isArray(source) ? entries.map(([, item]) => item) : Object.fromEntries(entries);
};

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

/**
 * Solid 1 stops at the first cleanup that throws, and the components after it live on.
 * Rows of a `<For>` are roots of their own and not in this tree: there it still stops.
 */
const guardCleanups = (owner: Owner, onError: (error: unknown) => void): void => {
  const { cleanups } = owner;

  if (cleanups !== null) {
    Object.assign(owner, {
      cleanups: cleanups.map((stop) => () => {
        try {
          stop();
        } catch (error) {
          onError(error);
        }
      }),
    });
  }
  owner.owned?.forEach((child) => guardCleanups(child, onError));
};

/** Solid 1 knows the tags of SVG and not of MathML, and would make plain unknown elements. */
const MATH_TAGS: ReadonlySet<string> = new Set(
  (
    'annotation annotation-xml maction math menclose merror mfenced mfrac mi mmultiscripts mn mo mover mpadded ' +
    'mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover semantics'
  ).split(' ')
);

const mathTag =
  (tag: string): AnyComponent =>
  (props) => {
    const element = getNextElement(() => document.createElementNS('http://www.w3.org/1998/Math/MathML', tag));

    spread(element, props, true);

    return element;
  };

const tagged = (component: string | AnyComponent, props: WeakKey): JSX.Element =>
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
  markup: (tag, attributes, children) => {
    // `attr:` keeps the text as it is. Without it Solid writes many as properties.
    // Not with a colon: Solid itself puts `xlink:href` in its namespace.
    const props: Props = Object.fromEntries(
      Object.entries(attributes).map(([name, value]) => [name.includes(':') ? name : `attr:${name}`, value])
    );

    // As an attribute it counts only while the parser makes the element.
    if (attributes.muted !== undefined) {
      props.muted = true;
    }

    return tagged(
      !isServer && MATH_TAGS.has(tag) ? mathTag(tag) : tag,
      children === undefined ? props : Object.defineProperty(props, 'children', { enumerable: true, get: children })
    );
  },
  merge: (...sources) => mergeProps(...(sources as Props[])),
  omit: (props, keys) => splitProps(props as Props, keys)[1],
  giveRef: (ref, value) => untrack(() => callRef(ref, value)),
  isStore,
  deep,
  mapList: (list, map) => createMemo(mapArray(list, (item) => map(item))),
  // A write is in the DOM at once here, unless an effect or a batch is running.
  settle: () => undefined,
  later: (write) => write(),
  mountRoot: (scope, host, view, onError): MountedRoot => {
    const root: { dispose: (() => void) | null; reset: (() => void) | null } = {
      dispose: null,
      reset: null,
    };

    runWithOwner(scope as unknown as Owner | null, () =>
      createRoot((dispose) => {
        const owner = getOwner();

        root.dispose = () => {
          if (owner !== null) {
            guardCleanups(owner, onError);
          }
          dispose();
        };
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
