import { DocSnapshot } from '../../../shared/agent/snapshot';
import { outputBlocksToSegments } from '../../../shared/rich-text/block-data';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { htmlToSegmentsDom } from '../../utils/rich-text-dom';
import { editorRichTextFieldsFor } from './editor-ports';

type SnapshotModules = Pick<BlokModules, 'Tools' | 'YjsManager'> & Partial<Pick<BlokModules, 'BlockManager'>>;

/**
 * What a tool shows and the document does not hold yet, such as columns its backend sent.
 * Opening a page writes nothing, so the document gets them with the next edit.
 */
const unsavedDataOf = (Blok: SnapshotModules, id: string | undefined): Record<string, unknown> => {
  const received: Array<Record<string, unknown>> = [];

  if (id !== undefined) {
    Blok.BlockManager?.getBlockById(id)?.call('readUnsavedData', {
      receive: (data: Record<string, unknown>) => received.push(data),
    });
  }

  return received[0] ?? {};
};

export const editorSnapshot = (Blok: SnapshotModules): DocSnapshot => {
  const fieldsFor = editorRichTextFieldsFor(Blok);
  const blocks = Blok.YjsManager.toJSON().map(block => ({
    ...block,
    data: Object.fromEntries(Object.entries({ ...block.data, ...unsavedDataOf(Blok, block.id) }).map(([key, value]) =>
      [key, fieldsFor(block.type).includes(key)
        ? Blok.YjsManager.richSegmentsOf(value) ?? htmlToSegmentsDom(typeof value === 'string' ? value : '')
        : value])),
  }));

  return DocSnapshot.fromOutput({
    ...Blok.YjsManager.getPageFields(),
    blocks: outputBlocksToSegments(blocks, fieldsFor, htmlToSegmentsDom),
  });
};

export const createRevisionCounter = (Blok: Pick<BlokModules, 'YjsManager'>): { value(): string; dispose(): void } => {
  const state = { count: 0 };
  const dispose = Blok.YjsManager.onAnyDocUpdate(() => {
    state.count++;
  });

  return { value: () => `e${state.count}`, dispose };
};
