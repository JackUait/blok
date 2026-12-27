import { emitPatch } from './plan-block';

import type { PlanState } from './plan-state';
import type { SnapBlock } from './snapshot';

export interface BlockPatch { readonly id: string; readonly patch: Record<string, unknown> }

/** The fields of a row that hold no address of their own and no rich text. Another field needs a look at the checks in write-validation first. */
const ROW_FIELDS = ['properties', 'convertedValues'];

// Deeper data goes the long way, which has the limits.
const FLAT_LEVELS = 3;

/**
 * Whether data is JSON of a few levels with no field called `url`, which the unsafe-URL check reads.
 * Loops, not callbacks: this runs for every value of every row.
 */
const isFlat = (value: unknown, levels: number): boolean => {
  if (typeof value !== 'object' || value === null) {
    return value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
  }
  if (levels === 0) {
    return false;
  }
  if (Object.hasOwn(value, 'url') || Object.hasOwn(value, '__proto__')) {
    return false;
  }
  for (const item of Object.values(value)) {
    if (typeof item !== 'string' && item !== null && !isFlat(item, levels - 1)) {
      return false;
    }
  }

  return true;
};

/** Whether emitPatch has nothing to do for these fields but to write them. A host can replace the row's tool. */
const areOwnFields = (state: PlanState, type: string, fields: readonly string[], cleared: readonly string[]): boolean => {
  const tool = state.tool(type);

  if (type !== 'database-row' || tool === undefined || tool.runtime.normalize !== undefined || tool.runtime.rejectWrite !== undefined) {
    return false;
  }
  const { viewState, richTextFields, data } = tool.entry;
  const required = Array.isArray(data.required) ? data.required : [];

  return fields.every(field => ROW_FIELDS.includes(field) && state.ctx.ports.keepsText?.(type, field) === true &&
    !viewState.includes(field) && !richTextFields.includes(field)) &&
    cleared.every(field => !required.includes(field) && !Object.hasOwn(tool.runtime.cleared ?? {}, field));
};

/**
 * emitPatch for many blocks, one after another. A plain patch, such as a row's new values, goes straight
 * into the plan: what emitPatch would find about its fields is worked out once per type and set of fields.
 * The caller gives the patches away: nothing writes into them later.
 */
export const emitPatches = (state: PlanState, writes: readonly BlockPatch[]): void => {
  const known = new Map<string, boolean>();
  const last: { block?: SnapBlock } = {};
  // The plan refuses an id for what it names, or for a comment around it. A sibling of the same type has the same answer.
  const blockOf = (id: string): SnapBlock => {
    const block = id.startsWith('$') ? undefined : state.draft.get(id);
    const isLikeLast = block !== undefined && block.type === last.block?.type && block.parent === last.block.parent;

    last.block = isLikeLast ? block : state.requireBlock(id, '/id');

    return last.block;
  };
  const isPlain = (block: SnapBlock, patch: Record<string, unknown>): boolean => {
    const fields = Object.keys(patch);
    const cleared: string[] = [];

    for (const field of fields) {
      const value = patch[field];

      if (value === null) {
        cleared.push(field);
      } else if (!isFlat(value, FLAT_LEVELS)) {
        return false;
      }
    }
    const shape = `${block.type} ${fields.join()} ${cleared.join()}`;
    const plain = known.get(shape) ?? areOwnFields(state, block.type, fields, cleared);

    known.set(shape, plain);

    return plain && fields.length > 0;
  };

  for (const { id, patch } of writes) {
    const block = blockOf(id);

    if (isPlain(block, patch)) {
      state.emitPlain({ op: 'setData', id: block.id, patch });
    } else {
      emitPatch(state, block, patch);
    }
  }
};
