import { createStore } from 'solid-js';

/** A store and a way to edit it in place. `make-store.solid1.ts` is the same for Solid 1. */
export const makeStore = <T extends WeakKey>(source: T): { store: T; edit(change: (draft: T) => void): void } => {
  const [store, setStore] = createStore<{ root: T }>({ root: source });

  return {
    get store() {
      return store.root;
    },
    edit: (change) => setStore((draft) => change(draft.root)),
  };
};
