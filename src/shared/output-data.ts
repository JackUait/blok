/**
 * Public utilities for working with saved editor documents (`OutputData`).
 *
 * Consumers persisting editor content need two recurring predicates that the
 * editor itself already relies on internally:
 *
 * - structural equality, to dedupe the `data → render → onSave → data` echo
 *   round-trip without clobbering the caret;
 * - emptiness, to decide whether a document carries any user content
 *   (placeholder states, "save" button gating, skipping empty submissions).
 *
 * Both accept the loose wire shape (`data: null`, `id: null`, `parent: null`,
 * `content: null`, nullish documents) so backend DTOs can be passed as-is.
 */
import { deepEqual } from './deep-equal';

import type { LooseOutputBlockData, LooseOutputData, OutputBlockData, OutputData } from '../../types';

type AnyOutputData = OutputData | LooseOutputData | null | undefined;

/**
 * Normalizes one block from the loose wire shape into the strict saved shape.
 * The single definition of how the wire spells "absent": `null`/`''` ids and
 * parents, `null`/`[]` content, `null`/missing data. Shared by
 * {@link normalizeOutputBlocks} and {@link equalsOutputBlock} so a DTO and its
 * saved echo are judged under the same rules.
 * @param block - a block in either the strict or the loose wire shape
 * @returns the block in the strict saved shape
 */
function normalizeOutputBlock(block: OutputBlockData | LooseOutputBlockData): OutputBlockData {
  const { id, data, parent, content, ...rest } = block;

  return {
    ...rest,
    ...(typeof id === 'string' && id !== '' ? { id } : {}),
    ...(typeof parent === 'string' && parent !== '' ? { parent } : {}),
    ...(Array.isArray(content) && content.length > 0 ? { content } : {}),
    data: data ?? {},
  };
}

/**
 * Compares two blocks structurally. Both sides are normalized first
 * ({@link normalizeOutputBlock}), so the loose wire spellings of "absent"
 * (`parent: null`, `content: null`, `data: null`) equal the saved shape that
 * omits them. The `id` participates only when BOTH blocks carry one: the editor
 * mints a fresh id whenever content arrives without one, so an id-less origin
 * document must still compare equal to its saved echo.
 *
 * Edit metadata (`lastEditedAt`/`lastEditedBy`/`lastEditedWith`,
 * `createdAt`/`createdBy`/`createdWith`) never
 * participates: it records WHO touched the block and WHEN, not what it says, so
 * a document whose only delta is a stamp is not a content change.
 * @param a - first block to compare
 * @param b - second block to compare
 * @returns true when the blocks are structurally equal
 */
function equalsOutputBlock(
  a: OutputBlockData | LooseOutputBlockData,
  b: OutputBlockData | LooseOutputBlockData
): boolean {
  const { id: idA, lastEditedAt: _editedAtA, lastEditedBy: _editedByA, lastEditedWith: _editedWithA, createdAt: _createdAtA, createdBy: _createdByA, createdWith: _createdWithA, ...restA } = normalizeOutputBlock(a);
  const { id: idB, lastEditedAt: _editedAtB, lastEditedBy: _editedByB, lastEditedWith: _editedWithB, createdAt: _createdAtB, createdBy: _createdByB, createdWith: _createdWithB, ...restB } = normalizeOutputBlock(b);

  const hasIdA = typeof idA === 'string' && idA !== '';
  const hasIdB = typeof idB === 'string' && idB !== '';

  if (hasIdA && hasIdB && idA !== idB) {
    return false;
  }

  return deepEqual(restA, restB);
}

/**
 * The tool a pristine editor seeds its first (empty) block with. An empty block
 * of this type is UI scaffolding, not user content — see
 * {@link EqualsOutputDataOptions.ignoreEmptyDefaultBlocks}.
 */
const DEFAULT_BLOCK_TYPE = 'paragraph';

/**
 * Options for {@link equalsOutputData}.
 */
export interface EqualsOutputDataOptions {
  /**
   * Ignore empty default blocks on both sides before comparing. A fresh editor
   * always seeds one empty default paragraph, so a pristine document
   * (`[{ type: 'paragraph', data: { text: '' } }]`) does not content-equal a
   * saved-empty baseline (`[]`) by default. Turn this on for dirty-vs-baseline
   * checks ("has the user actually typed anything?"): empty blocks of the
   * default paragraph tool are dropped from both documents first, so pristine
   * scaffolding and trailing empty lines don't register as a change. Empty
   * NON-default blocks (a content-less divider, an empty image) are kept — they
   * are meaningful content.
   */
  ignoreEmptyDefaultBlocks?: boolean;
}

/**
 * True for an empty block of the default paragraph tool — the editor's own
 * scaffolding, not user content.
 * @param block - block to inspect
 * @returns true when the block is an empty default paragraph
 */
function isEmptyDefaultBlock(block: OutputBlockData | LooseOutputBlockData): boolean {
  return block.type === DEFAULT_BLOCK_TYPE && isEmptyValue(block.data);
}

/**
 * Resolves the blocks to compare for a document, dropping empty default blocks
 * when {@link EqualsOutputDataOptions.ignoreEmptyDefaultBlocks} is set.
 * @param data - document whose blocks are collected
 * @param options - comparison options
 * @returns the blocks to compare
 */
function comparableBlocks(
  data: AnyOutputData,
  options?: EqualsOutputDataOptions
): Array<OutputBlockData | LooseOutputBlockData> {
  const blocks = data?.blocks ?? [];

  if (options?.ignoreEmptyDefaultBlocks === true) {
    return blocks.filter((block) => !isEmptyDefaultBlock(block));
  }

  return blocks;
}

/**
 * Structural equality for saved documents. Compares the page `title`, `icon`
 * and `cover` (absent, `''` and `null` all mean none) and the `blocks` arrays
 * deeply; the volatile `time` and `version` envelope fields are ignored, so a
 * document round-tripped through `save()` compares equal to its echo. Block
 * ids are compared only when both sides carry one — the editor mints fresh
 * ids for id-less content, so a legacy document still equals its saved echo.
 * Edit metadata (`lastEditedAt`, `createdAt` and who made them) is ignored for the same reason:
 * it records who touched a block and when, not what it says. Nullish documents
 * compare equal to `{ blocks: [] }`.
 *
 * Pass `{ ignoreEmptyDefaultBlocks: true }` for dirty-vs-baseline checks so a
 * pristine editor (one empty default paragraph) equals a saved-empty baseline —
 * see {@link EqualsOutputDataOptions}.
 * @param a - first document to compare
 * @param b - second document to compare
 * @param options - comparison options
 * @returns true when both documents hold structurally equal blocks
 */
export function equalsOutputData(a: AnyOutputData, b: AnyOutputData, options?: EqualsOutputDataOptions): boolean {
  const blocksA = comparableBlocks(a, options);
  const blocksB = comparableBlocks(b, options);

  return (a?.title || undefined) === (b?.title || undefined) &&
    deepEqual(a?.icon ?? undefined, b?.icon ?? undefined) &&
    deepEqual(a?.cover ?? undefined, b?.cover ?? undefined) &&
    blocksA.length === blocksB.length &&
    blocksA.every((block, index) => equalsOutputBlock(block, blocksB[index]));
}

/**
 * A bounded window of the editor's recently emitted `onSave` payloads, used by
 * the framework adapters to recognize controlled-`data` echoes. Deduping
 * against only the LAST emitted payload is not enough: a host that persists on
 * save and refetches can hand the adapter a STALE echo — an earlier save
 * arriving after a newer one already replaced the baseline — and re-rendering
 * it would clobber the caret and any content typed since. Matching is
 * structural ({@link equalsOutputData}), so envelopes reshaped in transit
 * (fresh `time`, stripped ids) still count as echoes.
 * @param capacity - number of payloads retained before the oldest is evicted
 * @returns the echo window
 */
export function createEmittedEchoWindow(capacity: number = 20): {
  /** Records a payload the editor emitted via `onSave`. */
  record(data: OutputData | LooseOutputData): void;
  /** True when the document content-equals any recorded payload. */
  matches(data: AnyOutputData): boolean;
  /** Forgets all recorded payloads (external content took over). */
  clear(): void;
} {
  const emitted: Array<OutputData | LooseOutputData> = [];

  return {
    record(data: OutputData | LooseOutputData): void {
      emitted.push(data);
      if (emitted.length > capacity) {
        emitted.shift();
      }
    },
    matches(data: AnyOutputData): boolean {
      return emitted.some((payload) => equalsOutputData(payload, data));
    },
    clear(): void {
      emitted.length = 0;
    },
  };
}

/**
 * A shared, deeply frozen empty document. Consumers persisting editor content
 * repeatedly hand-write `{ blocks: [] }` for cleared/pristine baselines; this
 * is the canonical value to use instead. Frozen (blocks array included) so a
 * shared reference can never be mutated into a stale non-empty baseline.
 */
export const EMPTY_OUTPUT_DATA: OutputData = Object.freeze({
  // Freeze the array too, so a shared reference can't be mutated. The public
  // `blocks` type is mutable (`OutputBlockData[]`), so the frozen (readonly)
  // array is re-widened through `unknown` — runtime stays frozen.
  blocks: Object.freeze([]) as unknown as OutputBlockData[],
});

/**
 * Maps a controlled `data` value to something the editor's `render()` accepts.
 * A whole-document `null` — a controlled "clear to empty" — becomes
 * `{ blocks: [] }`; any real document passes through untouched.
 *
 * The framework adapters (React/Vue/Angular) route their reactive `data` path
 * through this so a `null` never reaches `render()`, whose strict guard reads
 * `data.blocks` and would throw on `null`. `undefined` (uncontrolled) is handled
 * by the adapters before this point, so it is intentionally not an input here.
 * @param data - a controlled document, or `null` for an empty document
 * @returns a document `render()` can consume
 */
export function toRenderableData(data: OutputData | LooseOutputData | null): OutputData | LooseOutputData {
  return data === null ? { blocks: [] } : data;
}

/**
 * Normalizes blocks from the loose wire shape into the strict saved shape at
 * the editor's input boundaries: a `null`/missing `data` becomes `{}`, a
 * `null`/empty `id` is dropped so the block factory generates a fresh one, and
 * nullish/empty hierarchy references (`parent`, `content`) are dropped so a
 * root-level, childless block is spelled the one way the editor and `save()`
 * both spell it — absent. Idempotent — strict blocks pass through unchanged
 * (shallow-copied).
 * @param blocks - blocks in either the strict or the loose wire shape
 * @returns blocks in the strict saved shape
 */
export function normalizeOutputBlocks(blocks: Array<OutputBlockData | LooseOutputBlockData>): OutputBlockData[] {
  return blocks.map(normalizeOutputBlock);
}

/**
 * The page fields of a document, without the ones that mean "none".
 * @param data - a document in the strict or loose wire shape
 */
export function pageFieldsOf({ title, icon, cover }: OutputData | LooseOutputData): Pick<OutputData, 'title' | 'icon' | 'cover'> {
  return {
    ...(typeof title === 'string' && title !== '' ? { title } : {}),
    ...(icon !== undefined && icon !== null ? { icon } : {}),
    ...(cover !== undefined && cover !== null ? { cover } : {}),
  };
}

/**
 * Normalizes a whole loose wire document into the strict saved
 * {@link OutputData} shape at an input boundary. A nullish document becomes
 * `{ blocks: [] }`; `null` envelope fields (`time`/`version`/`title`/`icon`/`cover`)
 * are dropped and a non-empty `id` is kept; each block is passed through {@link normalizeOutputBlocks}, so `null`/missing
 * `data` becomes `{}`, `null`/empty ids are dropped for regeneration and
 * nullish/empty `parent`/`content` references are dropped as absent.
 *
 * Unlike a hand-written `blocks.map(...)` mapper, this preserves every block
 * passthrough field — `tunes`, real `parent`/`content` references, `indent`,
 * edit metadata — so a backend DTO can be turned into strict `OutputData`
 * without silently losing hierarchy or tunes. Idempotent: a strict document
 * passes through unchanged (shallow-copied).
 * @param data - a document in the strict or loose wire shape, or nullish
 * @returns the document in the strict saved shape
 */
export function normalizeOutputData(data: AnyOutputData): OutputData {
  if (data === null || data === undefined) {
    return { blocks: [] };
  }

  return {
    ...(typeof data.id === 'string' && data.id !== '' ? { id: data.id } : {}),
    ...(typeof data.version === 'string' ? { version: data.version } : {}),
    ...(typeof data.time === 'number' ? { time: data.time } : {}),
    ...pageFieldsOf(data),
    blocks: normalizeOutputBlocks(data.blocks),
  };
}

/**
 * True when the value carries no user content: blank/whitespace-only strings,
 * empty arrays, plain objects whose values are all empty, and nullish values.
 * Numbers and booleans are presentation metadata (`level`, `checked`, styles)
 * and never count as content on their own.
 * @param value - block data value to inspect
 * @returns true when the value carries no user content
 */
function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }

  if (typeof value === 'string') {
    return value.trim() === '';
  }

  if (Array.isArray(value)) {
    return value.every(isEmptyValue);
  }

  if (typeof value === 'object') {
    return Object.values(value).every(isEmptyValue);
  }

  // Numbers, booleans and other primitives are metadata, not content.
  return true;
}

/**
 * True when the document carries no user content: it is nullish, has no
 * blocks, or every block's data holds only empty values (see
 * {@link isEmptyValue}). Note that content-less visual blocks (e.g. a divider,
 * whose data is `{}`) count as empty — check `blocks.length` when mere block
 * presence matters.
 * @param data - document to inspect
 * @returns true when the document carries no user content
 */
export function isEmptyOutputData(data: AnyOutputData): boolean {
  const blocks = data?.blocks ?? [];

  return blocks.every((block) => isEmptyValue(block.data));
}
