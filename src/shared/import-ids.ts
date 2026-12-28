/**
 * Block ids for one conversion. The random part keeps two conversions of the
 * same millisecond apart. No `crypto`: the script engines of the servers have
 * none. Lower case and digits only: the server fixtures blank ids by that shape.
 * @param kind - what the blocks are read from
 */
export const createImportIds = (kind: 'md' | 'html'): () => string => {
  const prefix = `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const state = { counter: 0 };

  return () => `${prefix}-${(state.counter++).toString(36)}`;
};
