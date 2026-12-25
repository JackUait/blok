/** Same shape in both majors. Declared here, so shared code needs no import from Solid. */
export type Accessor<T> = () => T;
export type Component<Props = Record<string, never>> = (props: Props) => unknown;

/** One signal. A function value is stored, never called. */
export interface Cell<T> {
  get(): T;
  set(value: T): void;
}

/** An owner of the running major. Never look inside. */
export type Scope = { readonly __scope: unique symbol };

/** One tree of its own, in an element core owns. */
export interface MountedRoot {
  /**
   * Change signals the tree reads. If the tree had thrown, it is also drawn again
   * with the new values: it may have read them untracked.
   */
  update(write: () => void): void;
  /** Never throws. Leaves the host empty. An error in a cleanup goes to `onError`. */
  dispose(): void;
}

export interface SolidContext<T> {
  provide(value: T, children: () => unknown): unknown;
  /** Null without a provider. */
  use(): T | null;
}

/** What an effect runs on a new value. It may return a cleanup. */
type Run<T> = (value: T) => void | (() => void);

/**
 * Everything the package takes from Solid. One file per major implements it,
 * and the build picks the file.
 */
export interface SolidRuntime {
  readonly isServer: boolean;
  /** Compares with `Object.is`. May be written anywhere, also in a component body. */
  cell<T>(value: T): Cell<T>;
  memo<T>(read: () => T): Accessor<T>;
  /** Only `read` is tracked. On a server `read` may run, `run` never does. */
  effect<T>(read: () => T, run: Run<T>): void;
  /** Like `effect`, but the first `run` happens before this returns. */
  syncEffect<T>(read: () => T, run: Run<T>): void;
  /** Once, after the component is in place. */
  ready(run: () => void | (() => void)): void;
  untrack<T>(read: () => T): T;
  /** Take it in a component body. A root mounted under it sees the contexts of that body. */
  scope(): Scope;
  component(type: unknown, props: WeakKey): unknown;
  context<T>(name: string): SolidContext<T>;
  div(attributes: WeakKey, ref?: (element: HTMLDivElement) => void): unknown;
  element(tag: string, props: WeakKey): unknown;
  /** An element with the attributes as HTML text has them: `checked=""` is a tick. */
  markup(tag: string, attributes: Readonly<Record<string, string>>, children?: () => unknown): unknown;
  /** One props object that stays live. A later source wins. */
  merge(...sources: WeakKey[]): WeakKey;
  omit(props: WeakKey, keys: readonly PropertyKey[]): WeakKey;
  /** Hand a value to a host's `ref`: a function, a list of them, or nothing. */
  giveRef(ref: unknown, value: unknown): void;
  /** Whether this is a store proxy, not the object behind it. */
  isStore(value: WeakKey): boolean;
  /** A store as plain data, tracked whole. One source for each object, not for each key: a large document has too many. */
  deep(value: unknown): unknown;
  /** One `map` call per item reference. A kept item keeps its result. */
  mapList<T, R>(list: () => readonly T[], map: (item: T) => R): Accessor<R[]>;
  /** Land all pending writes and draw them. Inside an effect the DOM is right only when it ends. */
  settle(): void;
  /** A write that a pending fetch of the host cannot hold back. */
  later(write: () => void): void;
  /** Draws before it returns, except while the page hydrates. Null scope: no contexts. */
  mountRoot(
    scope: Scope | null,
    host: HTMLElement,
    view: () => unknown,
    onError: (error: unknown) => void
  ): MountedRoot;
}
