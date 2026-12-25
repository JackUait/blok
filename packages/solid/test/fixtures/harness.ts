import * as Solid from 'solid-js';
import { render } from '@solidjs/web';
import type { Component } from '../../src/runtime-contract';
import { solid } from '../../src/solid-runtime';

/** Solid 1 runs the same tests through an alias. Ask here only for what one major cannot do. */
export const isSolid2 = 'flush' in Solid;

/** An effect a host wrote itself: our runtime does not know that it runs. */
export const hostEffect = <T>(read: () => T, run: (value: T) => void): void => {
  if (isSolid2) {
    Solid.createEffect(read, (value) => run(value));

    return;
  }
  const createEffect = Solid.createEffect as unknown as (effect: () => void) => void;

  createEffect(() => run(read()));
};

const disposers = new Set<() => void>();

const themeContext = solid.context<string>('test-theme');

export const provideTheme = (theme: string, children: () => unknown): unknown =>
  themeContext.provide(theme, children);

export const useTheme = (): string | null => themeContext.use();

/** Let promises and effects end. */
export const settle = async (): Promise<void> => {
  solid.settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  solid.settle();
};

export interface Rendered {
  target: HTMLElement;
  destroy(): void;
}

/** Render as an app does, in the page. */
export const renderView = (view: () => unknown): Rendered => {
  const target = document.createElement('div');

  document.body.appendChild(target);
  const dispose = render(() => view() as Node, target);
  const destroy = (): void => {
    if (disposers.delete(destroy)) {
      dispose();
    }
  };

  disposers.add(destroy);
  solid.settle();

  return { target, destroy };
};

export interface RenderedComponent<Props> extends Rendered {
  /** Change props, then run effects. Name every prop you will set in `initial`. */
  set(patch: Partial<Props>): void;
}

/** Each prop is a getter over a cell, as compiled JSX makes them. */
export const renderComponent = <Props extends WeakKey>(
  component: Component<Props>,
  initial: NoInfer<Props>,
  options: { theme?: string } = {}
): RenderedComponent<Props> => {
  const cells = new Map(Object.entries(initial).map(([key, value]) => [key, solid.cell<unknown>(value)]));
  const props = {};

  cells.forEach((cell, key) => Object.defineProperty(props, key, { enumerable: true, get: () => cell.get() }));

  const draw = (): unknown => solid.component(component, props);
  const { theme } = options;
  const rendered = renderView(() => (theme === undefined ? draw() : provideTheme(theme, draw)));

  return {
    ...rendered,
    set(patch): void {
      Object.entries(patch).forEach(([key, value]) => {
        const cell = cells.get(key);

        if (cell === undefined) {
          throw new Error(`renderComponent: "${key}" is not in the initial props`);
        }
        cell.set(value);
      });
      solid.settle();
    },
  };
};

/** Call it in `afterEach`. */
export const cleanup = async (): Promise<void> => {
  [...disposers].forEach((destroy) => destroy());
  await settle();
  document.body.innerHTML = '';
};
