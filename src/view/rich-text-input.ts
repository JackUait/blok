/**
 * Segment rich text → HTML at the door of the view renderer, so every reader
 * below it keeps working on HTML strings.
 *
 * PURITY CONTRACT: only pure imports (src/shared/*, src/view/*).
 */
import type { OutputBlockData } from '../../types';
import { blockDataToHtml, legacyNestingFor, richTextFieldsFor } from '../shared/rich-text/block-data';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The data of one entry as {@link viewBlocksToHtml} gives it: `data` itself when nothing in it is rich text. */
export const viewDataToHtml = (
  block: Record<string, unknown>,
  data: Record<string, unknown>,
  unmarkedTypes?: ReadonlySet<string>
): Record<string, unknown> => {
  const type = typeof block.type === 'string' ? block.type : '';

  const nesting = legacyNestingFor(type);
  const options = unmarkedTypes?.has(type) === true ? { ...nesting, unmarked: true } : nesting;

  return blockDataToHtml(data, richTextFieldsFor(type), richTextFieldsFor, options);
};

/**
 * Rich-text fields holding segments become HTML strings, legacy `items[]` and
 * `body.blocks` included. Entries that are not
 * a block with record `data` pass through untouched: the view tolerates the
 * loose wire shape and decides itself what to skip.
 * @param blocks - raw `blocks` entries
 * @param unmarkedTypes - block types read for their text alone, so their marks are left out
 */
export const viewBlocksToHtml = (blocks: OutputBlockData[], unmarkedTypes?: ReadonlySet<string>): OutputBlockData[] =>
  blocks.map((block: unknown) => {
    if (!isRecord(block) || !isRecord(block.data)) {
      return block as OutputBlockData;
    }

    const data = viewDataToHtml(block, block.data, unmarkedTypes);

    return (data === block.data ? block : { ...block, data }) as unknown as OutputBlockData;
  });
