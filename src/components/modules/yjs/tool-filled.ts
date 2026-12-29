import * as Y from 'yjs';

/**
 * What a tool writes into a block by itself when a page draws it, by block type
 * and data key. No control of any released version sets such a value first. A
 * value a person can set must not be listed: undo would take their edit away.
 */
const FILLED_BY_TOOL: Readonly<Record<string, readonly string[]>> = {
  // Up to 3.0.2 a table measures its columns on every page that receives it.
  table: ['initialColWidth'],
  // Every page that loads the picture.
  image: ['naturalWidth', 'naturalHeight'],
};

/** Nobody can leave an empty value first: they would have to empty one that was there. */
const isEmptyValue = (value: unknown): boolean => value === ''
  || ((value instanceof Y.Text || value instanceof Y.Array) && value.length === 0)
  || (value instanceof Y.Map && value.size === 0);

/**
 * @param item - a live item of a shared type
 * @returns whether it is a block's data field that its tool filled in
 */
export const isFilledByTool = (item: Y.Item): boolean => {
  const block = item.parent instanceof Y.Map && item.parent._item?.parentSub === 'data' ? item.parent._item.parent : null;

  // An origin means the writer replaced a value that was there.
  if (!(block instanceof Y.Map) || item.origin !== null || item.parentSub === null) {
    return false;
  }

  const [ value ] = item.content.getContent() as unknown[];
  // Not `get('type')`: a replay may delete the type first, and the answer must not change halfway.
  const [ type ] = (block._map.get('type')?.content.getContent() ?? []) as unknown[];
  const fills = typeof type === 'string' && Object.hasOwn(FILLED_BY_TOOL, type) ? FILLED_BY_TOOL[type] : [];

  return isEmptyValue(value) || fills.includes(item.parentSub);
};
