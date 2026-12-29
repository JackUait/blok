import type { BlokModules } from '../../../types-internal/blok-modules';
import type { CrossBlockTextSelection } from '../../selection/cross-block-range';
import { applySpanningSelection, textRangeDeletePlan } from '../../selection/cross-block-range';
import { placeIn, placeNow, type PastePlace } from './paste-place';

const pointAt = (range: Range, toStart: boolean): Range => {
  const point = range.cloneRange();

  point.collapse(toStart);

  return point;
};

/**
 * Text selected across blocks that a paste is about to replace, kept while the
 * paste code loads. The page stays in use meanwhile, so the text is replaced
 * only when it is still what was selected.
 */
export class TextUnderPaste {
  /** Where the last paste over this text ended: the next one goes there, as with the code in. */
  public landed: PastePlace | null = null;
  /** Pastes over this text that have not landed yet. */
  public waiting = 0;

  private readonly start: PastePlace;
  private readonly end: PastePlace;
  private readonly range: Range;
  /** The selected blocks, from the first one down. */
  private readonly blockIds: string[];
  private readonly content: string;
  private isEditedByPeer = false;

  /** Stops watching the peers' edits. */
  public readonly release: () => void;

  constructor(private readonly Blok: BlokModules, selection: CrossBlockTextSelection) {
    this.range = selection.range.cloneRange();
    this.start = placeIn(selection.startBlock, pointAt(this.range, true));
    this.end = placeIn(selection.endBlock, pointAt(this.range, false));
    this.blockIds = selection.subRanges.map(({ block }) => block.id);
    this.content = this.contentOf(selection);

    const inside = new Set(this.blocksInside(selection));

    // The text says nothing of a ticked to-do or another picture, and the delete takes those too.
    this.release = Blok.YjsManager.onBlocksChanged((event) => {
      const ids = event.type === 'batch-add' ? event.blockIds : [event.blockId];

      this.isEditedByPeer ||= event.origin === 'remote' && ids.some(id => inside.has(id));
    });
  }

  /** Whether `range` selects the same text, so its paste follows the one before it. */
  public isUnder(range: Range): boolean {
    return range.startContainer === this.range.startContainer && range.startOffset === this.range.startOffset &&
      range.endContainer === this.range.endContainer && range.endOffset === this.range.endOffset;
  }

  /**
   * Selects the text again.
   * @returns false when it is not what was selected any more
   */
  public select(): boolean {
    const [from, to] = [this.start, this.end].map((place) => {
      const block = place.blockId === undefined ? undefined : this.Blok.BlockManager.getBlockById(place.blockId);

      return block === undefined ? undefined : placeNow(block, place)?.range;
    });

    if (this.isEditedByPeer || from === undefined || to === undefined) {
      return false;
    }
    applySpanningSelection(
      { node: from.startContainer, offset: from.startOffset },
      { node: to.startContainer, offset: to.startOffset }
    );
    const selection = this.Blok.CrossBlockSelection.textSelection;

    return selection !== null && this.contentOf(selection) === this.content;
  }

  /** Where a paste goes that replaces nothing: before the text, or before what is left of it. */
  public get place(): PastePlace {
    const { BlockManager } = this.Blok;
    const block = this.blockIds.map(id => BlockManager.getBlockById(id)).find(each => each !== undefined);

    return block === undefined || block.id === this.start.blockId
      ? this.start
      : { blockId: block.id, inputIndex: 0, offset: 0, endOffset: 0, range: null, startNode: null, endNode: null };
  }

  private blocksInside({ subRanges }: CrossBlockTextSelection): string[] {
    const plan = textRangeDeletePlan(this.Blok.BlockManager.blocks, subRanges[0].block, subRanges[subRanges.length - 1].block);

    return plan?.inside.map(({ id }) => id) ?? [];
  }

  private contentOf(selection: CrossBlockTextSelection): string {
    return JSON.stringify([selection.subRanges.map(({ block, range }) => [block.id, range.toString()]), this.blocksInside(selection)]);
  }
}
