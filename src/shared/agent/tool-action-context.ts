import { approvalKey, approvalNeeded, plainLine } from './approval';
import { AgentFailure } from './errors';
import { splitCommandName } from './names';
import { buildPlannedBlock, checkAgentInsert, emitMove, emitPatch } from './plan-block';
import { emitPatches } from './plan-many';
import { PREPARE_PENDING } from './plan-state';
import { removesWithChildren } from './placement-rules';
import { cloneRecord } from './snapshot';
import { linkedRowHome } from '../database/linked-source';
import { allowPeek } from '../tool-actions/peek';

import type { AgentApprovalRequest, InsertSpec, PlannedBlock } from '../../../types/agent';
import type { ToolActionContext, ToolActionImpl } from '../../../types/tools/tool-description';
import type { PlanState } from './plan-state';
import type { SnapBlock } from './snapshot';

export type RecordingContext = ToolActionContext;

/** A built-in action that writes the comment blocks under its own block. Not on the public type: no host tool reaches comments. */
export type AnnotationActionImpl<Args = unknown, Result = unknown> = ToolActionImpl<Args, undefined, Result> & { readonly reachesAnnotations: true };

const reachesAnnotations = (impl: ToolActionImpl): impl is AnnotationActionImpl =>
  'reachesAnnotations' in impl && impl.reachesAnnotations === true;

const pointerKey = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');
const view = (block: SnapBlock): NonNullable<ReturnType<RecordingContext['read']>> => ({
  id: block.id,
  type: block.type,
  data: cloneRecord(block.data),
  parentId: block.parent,
  children: [...block.content],
});

/** The command's block as it is now. Its data is copied when a tool asks for it: the built-in table commands do not. */
const targetView = (block: SnapBlock): NonNullable<ToolActionContext['block']> => {
  // A later write replaces fields of the draft's block, never the values in them.
  const fields = { ...block.data };
  const made: { data?: Record<string, unknown> } = {};

  return {
    id: block.id,
    type: block.type,
    get data() {
      return made.data ??= cloneRecord(fields);
    },
    set data(data) {
      made.data = data;
    },
    children: [...block.content],
  };
};

// A button lists a handful of callbacks and notifications; more is a loop, not a person's click.
const MAX_HOST_EFFECTS = 20;
// A confirmation is a sentence or two; a longer one is cut where the person can still read it.
const MAX_CONFIRMATION = 200;

export const createActionContext = (state: PlanState, block: SnapBlock | undefined, tool: string): RecordingContext => {
  const home = block === undefined ? undefined : linkedRowHome({ id: block.id, type: block.type, data: block.data }, id => state.draft.get(id));
  // A linked view's rows live in its source: its row actions write there (tool-actions/database rowHome).
  const homes = new Set<string>(block === undefined ? [] : [block.id, ...(home !== undefined && 'databaseId' in home ? [home.databaseId] : [])]);
  const roots = new Set<string>(homes);
  const isScopedContainer = (id: string): boolean =>
    [...roots].some(root => id === root || state.draft.isUnder(id, root));
  // Ids from newId that a child spec may still claim, e.g. a table's cell blocks named in its content.
  const minted = new Set<string>();
  const claimMinted = (specs: readonly InsertSpec[]): void => specs.forEach((spec) => {
    if (spec.id !== undefined && minted.delete(spec.id)) {
      state.releaseReservation(spec.id);
    }
    claimMinted(spec.children ?? []);
  });

  /** A button question: bound to the row and the exact steps, so a yes covers only what the person saw. */
  const askAboutButton = (
    kind: 'database.buttonConfirm' | 'database.buttonHooks',
    bound: { rowId: string; steps: string },
    shown: Partial<AgentApprovalRequest>
  ): void => {
    if (block === undefined) {
      return state.fail('PRECONDITION_FAILED', `"${tool}" asked a person without a block.`);
    }
    const title = state.ctx.committedTitle?.(block.id);
    const request: AgentApprovalRequest = {
      ...shown, kind, blockId: block.id, rowId: bound.rowId, steps: bound.steps, ...(title !== undefined && { title }),
    };

    if (state.ctx.approved?.has(approvalKey(request)) !== true) {
      throw approvalNeeded(request);
    }
  };

  const context: RecordingContext = {
    tool,
    ...(block !== undefined && { block: targetView(block) }),
    read: id => {
      const found = state.draft.get(id);

      return found === undefined ? null : view(found);
    },
    insert: input => {
      const { parentId, position, copy, checked, ...spec } = input;

      if (checked === true && copy === true) {
        return state.fail('PRECONDITION_FAILED', `"${tool}" inserted a block both as a copy and as the agent's own.`);
      }

      claimMinted(spec.children ?? []);
      const placement = state.place(parentId, position ?? 'end');
      const build = (): PlannedBlock => buildPlannedBlock(state, spec, { id: placement.parentId }, '', false, undefined, {
        allowSelfPlaced: true, tool, isScopedContainer,
      });
      const planned = copy === true ? state.copyStored(build) : build();
      const nodes: Array<{ block: PlannedBlock; path: string }> = [{ block: planned, path: '' }];

      for (const node of nodes) {
        const field = (state.tool(node.block.type)?.entry.viewState ?? []).find(candidate => Object.hasOwn(node.block.data, candidate));

        if (field !== undefined) {
          state.fail('FIELD_NOT_WRITABLE', `"${field}" is view state. Agents do not set it.`, `${node.path}/data/${pointerKey(field)}`, {
            reason: 'view-state', field,
          });
        }
        node.block.children.forEach((child, index) => nodes.push({ block: child, path: `${node.path}/children/${index}` }));
      }

      if (checked === true) {
        checkAgentInsert(state, planned);
      }
      state.emit({ op: 'insert', block: planned, parentId: placement.parentId, afterId: placement.afterId });
      nodes.forEach(node => {
        if (node.block.type === tool) {
          roots.add(node.block.id);
        }
      });

      return planned.id;
    },
    update: (id, patch) => emitPatch(state, state.requireBlock(id, '/id'), patch),
    setRichText: (id, field, value) => {
      const target = state.requireBlock(id, '/id');
      const targetTool = state.tool(target.type)
        ?? state.fail('UNKNOWN_TOOL', `Block "${target.id}" is a "${target.type}", which is not registered here.`, '/id', { opaque: true });
      const fields = targetTool.entry.richTextFields;

      if (!fields.includes(field)) {
        state.fail('FIELD_NOT_RICH_TEXT', `"${field}" is not a rich-text field of "${target.type}". Rich fields: ${fields.join(', ') || 'none'}.`, '/field', { fields });
      }
      emitPatch(state, target, { [field]: value });
    },
    move: (id, to) => {
      // A child of this action's own block may go to another block of the same tool (a row to another database), nowhere else.
      const parent = state.draft.parentOf(id);
      const handOver = parent !== null && homes.has(parent) && typeof to.parentId === 'string'
        && state.draft.get(to.parentId)?.type === tool;

      emitMove(state, id, to.parentId, to.position, {
        allowSelfPlaced: true,
        isScopedContainer: target => isScopedContainer(target) || (handOver && target === to.parentId),
      });
    },
    remove: (id, opts = {}) => {
      const target = state.requireBlock(id, '/id');
      const entry = state.tool(target.type)?.entry;

      state.emit({
        op: 'remove', id: target.id,
        withChildren: opts.withChildren ?? removesWithChildren(entry, target.data, target.parent === null ? undefined : state.draft.get(target.parent)?.type),
      });
    },
    newId: () => {
      const id = state.reserveFreshId('/id');

      minted.add(id);

      return id;
    },
    ...(state.stamp.actorId === '' ? {} : { actorId: state.stamp.actorId }),
    now: state.stamp.at,
    richText: state.ctx.richText,
    fail: (code, message) => state.fail(code, message),
    hostEffect: (effect) => {
      if (block === undefined) {
        return state.fail('PRECONDITION_FAILED', `"${tool}" asked for a host hook without a block.`);
      }
      if (state.hostEffects.length >= MAX_HOST_EFFECTS) {
        return state.fail('PRECONDITION_FAILED', `One batch runs at most ${MAX_HOST_EFFECTS} host hooks.`);
      }
      state.hostEffects.push({ blockId: block.id, effect: JSON.parse(JSON.stringify(effect)) as Record<string, unknown> });
    },
    requireConfirmation: (confirmation) => {
      const line = (text: string | undefined, max?: number): string | undefined => (text === undefined ? undefined : plainLine(text, max));
      const message = line(confirmation.message, MAX_CONFIRMATION);
      const confirmLabel = line(confirmation.confirmLabel);
      const cancelLabel = line(confirmation.cancelLabel);

      askAboutButton('database.buttonConfirm', confirmation, {
        ...(message !== undefined && { message }),
        ...(confirmLabel !== undefined && { confirmLabel }), ...(cancelLabel !== undefined && { cancelLabel }),
      });
    },
    // The caller cleans what it shows: it is also what the host gets.
    requireHostHooks: (request) => askAboutButton('database.buttonHooks', request, { hooks: request.hooks }),
    requireApproval: (kind) => {
      if (block === undefined) {
        return state.fail('PRECONDITION_FAILED', `"${tool}" asked for approval without a block.`);
      }
      // A rename earlier in the batch must not reach the prompt, so the title is the saved one.
      const title = state.ctx.committedTitle?.(block.id);
      const request = { kind, blockId: block.id, ...(title !== undefined && { title }) };

      if (state.ctx.approved?.has(approvalKey(request)) !== true) {
        throw approvalNeeded(request);
      }
    },
  };

  return allowPeek(context, (id) => {
    const found = state.draft.get(id);

    return found === undefined ? null : { id, type: found.type, data: found.data, parentId: found.parent, children: found.content };
  }, (databaseId, templates) => state.draft.rowKeys(databaseId, templates), writes => emitPatches(state, writes));
};

export const planToolAction = (state: PlanState, name: string, args: Record<string, unknown>): unknown => {
  const entry = state.ctx.commands.get(name);
  const split = splitCommandName(name);

  if (entry === undefined || typeof entry.source !== 'object' || split === null) {
    return state.fail('UNKNOWN_COMMAND', `"${name}" is not a command here.`);
  }

  const { tool, target } = entry.source;
  const block = target === 'block' ? state.requireBlock(args.id, '/id') : undefined;

  if (block !== undefined && block.type !== tool) {
    state.fail('INVALID_ARGS', `"${name}" works on "${tool}" blocks; "${block.id}" is a "${block.type}".`, '/id');
  }

  const prepared = state.ctx.prepared.get(state.index);

  if (prepared === PREPARE_PENDING && target === 'block') {
    return {};
  }

  const actions = state.tool(tool)?.runtime.actions;
  const impl = actions !== undefined && Object.hasOwn(actions, split.action) ? actions[split.action] : undefined;

  if (impl === undefined) {
    return state.fail('COMMAND_UNAVAILABLE', `"${name}" has no handler in this runtime.`, '', { reason: 'runtime' });
  }

  try {
    const result = state.withAnnotationScope(block !== undefined && reachesAnnotations(impl) ? block.id : null, () =>
      impl.run(createActionContext(state, block, tool), args, prepared === PREPARE_PENDING ? undefined : prepared));

    if (result !== null && (typeof result === 'object' || typeof result === 'function') &&
        'then' in result && typeof result.then === 'function') {
      state.fail('PRECONDITION_FAILED', `"${name}" must run synchronously. Put async work in prepare.`);
    }

    return result;
  } catch (error) {
    if (error instanceof AgentFailure) {
      throw error;
    }

    return state.fail('TOOL_ACTION_FAILED', `"${name}" failed: ${error instanceof Error ? error.message : String(error)}`);
  }
};
