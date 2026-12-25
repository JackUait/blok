/** The Solid 1 half of major.jsx. scripts/build-solid-vendor.mjs swaps it in. */
import { createEffect, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';

export { render } from 'solid-js/web';

export const providerOf = (context) => context.Provider;

export const follow = (read, use) => {
  createEffect(() => {
    const value = read();

    untrack(() => use(value));
  });
};

export const createDocs = (initial) => {
  const [docs, setDocs] = createStore(initial);

  // Not setDocs(id, doc): that merges the new document into the old one.
  return [docs, (id, doc) => setDocs({ [id]: doc })];
};
