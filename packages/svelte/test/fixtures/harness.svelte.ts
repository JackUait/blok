import { flushSync, mount, tick, unmount, type Component } from 'svelte';

const mounted = new Set<Record<string, unknown>>();

export interface Rendered<Props, Exports> {
  props: Props;
  app: Exports;
  target: HTMLElement;
  /** Change props, then run effects. */
  set(patch: Partial<Props>): void;
  destroy(): Promise<void>;
}

class RawProps<Props> {
  public current = $state.raw() as Props;

  constructor(initial: Props) {
    this.current = initial;
  }
}

/** Mount with raw reactive props: values arrive as the test wrote them. */
export const renderComponent = <Props extends WeakKey, Exports extends WeakKey>(
  component: Component<Props, Exports>,
  initial: NoInfer<Props>
): Rendered<Props, Exports> => {
  const box = new RawProps<Props>(initial);
  const target = document.createElement('div');
  const props = new Proxy({} as Props, {
    get: (_target, key) => Reflect.get(box.current, key) as unknown,
    has: (_target, key) => key in box.current,
    ownKeys: () => Reflect.ownKeys(box.current),
    getOwnPropertyDescriptor: (_target, key) =>
      key in box.current
        ? { configurable: true, enumerable: true, get: () => Reflect.get(box.current, key) as unknown }
        : undefined,
  });

  document.body.appendChild(target);
  // `mount` wants an index signature, which an interface does not have.
  const app = mount(component as unknown as Component<Record<string, unknown>, Exports & Record<string, unknown>>, {
    target,
    props: props as Record<string, unknown>,
  });

  mounted.add(app);
  flushSync();

  return {
    props,
    app,
    target,
    set(patch): void {
      box.current = { ...box.current, ...patch };
      flushSync();
    },
    async destroy(): Promise<void> {
      mounted.delete(app);
      await unmount(app);
    },
  };
};

export const cleanup = async (): Promise<void> => {
  for (const app of mounted) {
    await unmount(app);
  }
  mounted.clear();
  document.body.innerHTML = '';
};

/** Let promises and effects settle. */
export const settle = async (): Promise<void> => {
  await tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
};
