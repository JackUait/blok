import { createStore, produce } from 'solid-js-1/store';

export const makeStore = <T extends WeakKey>(source: T): { store: T; edit(change: (draft: T) => void): void } => {
  const [store, setStore] = createStore<{ root: T }>({ root: source });

  return {
    get store() {
      return store.root;
    },
    edit: (change) => setStore(produce((draft) => change(draft.root))),
  };
};
