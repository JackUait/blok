import { DocSnapshot } from '../../../shared/agent/snapshot';
import { outputBlocksToSegments } from '../../../shared/rich-text/block-data';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { htmlToSegmentsDom } from '../../utils/rich-text-dom';
import { editorRichTextFieldsFor } from './editor-ports';

type SnapshotModules = Pick<BlokModules, 'Tools' | 'YjsManager'> & Partial<Pick<BlokModules, 'BlockManager'>>;

/** The data of blocks as segments, by the data the document gave: that object is another one after a change. */
const convertedData = new WeakMap<Record<string, unknown>, Record<string, unknown>>();

type OutputBlock = ReturnType<BlokModules['YjsManager']['toJSON']>[number];

const segmentsOf = (Blok: SnapshotModules, fieldsFor: (type: string) => string[], block: OutputBlock, data: Record<string, unknown>): Record<string, unknown> => {
  const fields = fieldsFor(block.type);
  const rich = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, fields.includes(key)
    ? Blok.YjsManager.richSegmentsOf(value) ?? htmlToSegmentsDom(typeof value === 'string' ? value : '')
    : value]));

  return outputBlocksToSegments([{ ...block, data: rich }], fieldsFor, htmlToSegmentsDom)[0].data;
};

/**
 * What tools show and the document does not hold yet, such as columns their backend sent.
 * Opening a page writes nothing, so the document gets them with the next edit.
 */
class UnsavedData {
  /** Whether the tool of a type has any to give: asked of its first block. */
  private readonly asks = new Map<string, boolean>();
  /** Blocks that are not on the page yet, so nobody could be asked. */
  public readonly absent: string[] = [];
  public found = false;

  constructor(private readonly Blok: SnapshotModules) {}

  public of({ id, type }: OutputBlock): Record<string, unknown> | undefined {
    if (id === undefined || this.asks.get(type) === false) {
      return undefined;
    }
    const block = this.Blok.BlockManager?.getBlockById(id);

    if (block === undefined) {
      this.absent.push(id);

      return undefined;
    }
    const asks = block.has('readUnsavedData');
    const received: Array<Record<string, unknown>> = [];

    this.asks.set(type, asks);
    if (asks) {
      this.found = true;
      block.call('readUnsavedData', { receive: (data: Record<string, unknown>) => received.push(data) });
    }

    return received[0];
  }
}

const readSnapshot = (Blok: SnapshotModules): { snapshot: DocSnapshot; unsaved: UnsavedData } => {
  const fieldsFor = editorRichTextFieldsFor(Blok);
  const unsaved = new UnsavedData(Blok);
  const blocks = Blok.YjsManager.keptBlocks().map((block) => {
    const extra = unsaved.of(block);

    if (extra !== undefined) {
      return { ...block, data: segmentsOf(Blok, fieldsFor, block, { ...block.data, ...extra }) };
    }
    const data = convertedData.get(block.data) ?? segmentsOf(Blok, fieldsFor, block, block.data);

    convertedData.set(block.data, data);

    return { ...block, data };
  });

  // Copies every value, so nobody can write into the kept data through a snapshot.
  return { snapshot: DocSnapshot.fromOutput({ ...Blok.YjsManager.getPageFields(), blocks }), unsaved };
};

export const editorSnapshot = (Blok: SnapshotModules): DocSnapshot => readSnapshot(Blok).snapshot;

/** The last snapshot again while the document stays the same: a command reads it to plan, and again before it writes. */
export class KeptSnapshot {
  private kept: { snapshot: DocSnapshot; revision: string; absent: readonly string[] } | null = null;
  private stopped = false;

  constructor(private readonly Blok: SnapshotModules, private readonly revision: () => string) {}

  public read(): DocSnapshot {
    // A pending write reaches the document, and its revision, only now.
    this.Blok.YjsManager.flushPendingBlockWrites();
    const { kept } = this;

    if (kept !== null && kept.revision === this.revision()
      && kept.absent.every(id => this.Blok.BlockManager?.getBlockById(id) === undefined)) {
      return kept.snapshot;
    }
    const { snapshot, unsaved } = readSnapshot(this.Blok);

    // Unsaved data changes without a new revision.
    this.kept = unsaved.found || this.stopped ? null : { snapshot, revision: this.revision(), absent: unsaved.absent };

    return snapshot;
  }

  /** Before others get objects of the snapshot: they may write into them. */
  public forget(): void {
    this.kept = null;
  }

  /** Before the revision stops counting: from then on every read is a new one. */
  public stop(): void {
    this.stopped = true;
    this.forget();
  }
}

export const createRevisionCounter = (Blok: Pick<BlokModules, 'YjsManager'>): { value(): string; dispose(): void } => {
  const state = { count: 0 };
  const dispose = Blok.YjsManager.onAnyDocUpdate(() => {
    state.count++;
  });

  return { value: () => `e${state.count}`, dispose };
};
