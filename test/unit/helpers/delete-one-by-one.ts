import type { API } from '../../../types';

type Blocks = API['blocks'];

/**
 * `delete` for a hand-written blocks API whose own delete takes one index:
 * blocks deleted `together` go one by one, last first, like in the editor.
 */
export const deleteOneByOne = (
  getBlockIndex: (id: string) => number | undefined,
  deleteOne: (index: number, setCaret?: boolean) => void
) => (index = 0, setCaret?: boolean, options?: Parameters<Blocks['delete']>[2]): Promise<void> => {
  const indices = options?.together?.map(getBlockIndex).filter((at): at is number => at !== undefined) ?? [index];

  indices.sort((a, b) => b - a).forEach((at) => deleteOne(at, setCaret));

  return Promise.resolve();
};
