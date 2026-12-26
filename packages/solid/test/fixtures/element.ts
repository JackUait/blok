import { solid } from '../../src/solid-runtime';

/**
 * An element without JSX. Write a part that changes as a function, as compiled
 * JSX does: `el('p', {}, () => ['count: ', () => count()])`.
 */
export const el = (tag: string, props: WeakKey = {}, children?: () => unknown): unknown =>
  solid.element(
    tag,
    children === undefined ? props : Object.defineProperty(props, 'children', { enumerable: true, get: children })
  );
