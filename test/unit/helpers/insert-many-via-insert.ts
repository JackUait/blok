import type { API, BlockAPI } from '../../../types';

type Blocks = API['blocks'];

/**
 * `insertMany` for a hand-written blocks API: each block goes through the
 * fake's own `insert`, so one fake serves callers of either method.
 */
export const insertManyViaInsert = function (
  this: Pick<Blocks, 'insert'> & Partial<Pick<Blocks, 'setBlockParent'>>,
  specs: Parameters<Blocks['insertMany']>[0],
  index?: number
): BlockAPI[] {
  return specs.map(({ type, data, id, tunes, parent }, i) => {
    const block = this.insert(type, data ?? undefined, {}, index === undefined ? undefined : index + i, false, false, id ?? undefined, tunes);

    if (parent !== undefined && parent !== null) {
      this.setBlockParent?.(block.id, parent);
    }

    return block;
  });
};
