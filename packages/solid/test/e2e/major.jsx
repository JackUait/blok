/** What this app writes in another way on each Solid. This is Solid 2; major.solid1.jsx is Solid 1. */
import { createEffect, createStore } from 'solid-js';

export { render } from '@solidjs/web';

/** The component that gives a context to its children. */
export const providerOf = (context) => context;

/** Run `use` with each new value of `read`. */
export const follow = (read, use) => {
  createEffect(read, (value) => {
    use(value);
  });
};

/** Documents by id in a store, and the way to replace one. */
export const createDocs = (initial) => {
  const [docs, setDocs] = createStore(initial);

  return [
    docs,
    (id, doc) => {
      setDocs((all) => {
        all[id] = doc;
      });
    },
  ];
};
