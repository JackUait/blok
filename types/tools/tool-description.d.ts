import type { BlockPosition } from '../api/blocks';
import type { InsertSpec, RichTextHelpers } from '../agent';
import type { RichText } from '../rich-text';
import type { ToolConfig } from './tool-config';

/** Only Blok schema-profile keywords are valid. */
export type BlokSchema = { readonly [keyword: string]: unknown };

/**
 * 'host' covers custom prepareInsert needs that Blok cannot inspect.
 * 'versionHistory' serves the history.versions, history.read and history.changes commands.
 */
export type HostService = 'uploader' | 'linkMetadata' | 'pageBackend' | 'host' | 'versionHistory';

export interface ToolActionDeclaration {
  /** camelCase; core prefixes the registry key. */
  name: string;
  summary: string;
  guidance?: string;
  /** Core adds id, parentId and position by target; do not declare them here. */
  args: BlokSchema;
  result?: BlokSchema;
  target: 'block' | 'create';
  /** Defaults to 'any'. */
  runtime?: 'any' | 'editor';
  /** Host effects must run alone in a batch. */
  effects?: 'host';
  /** The handler enforces these plain-text conditions. */
  preconditions?: string[];
  /** A missing service makes the command unavailable. */
  requires?: HostService[];
  /** Use these services when present; do not require them. */
  uses?: HostService[];
  /** Capability ids from the coverage ledger. */
  mirrors?: string[];
  /** Actions of this tool whose writes this one makes: a host hiding any of them hides this one too. */
  writesAs?: string[];
}

export interface BlockToolDescription {
  summary: string;
  guidance?: string;
  data: BlokSchema;
  defaultData?: Record<string, unknown>;
  examples?: Array<Record<string, unknown>>;
  summaryFields?: string[];
  /**
   * Required fields an agent may leave out: Blok fills them from defaultData and warns.
   * List only a field whose default changes no meaning, like a code language.
   */
  fillMissing?: string[];
  /** Entry i maps DOM input i; absent: one rich field maps to input 0, else block-level. */
  inputFields?: string[];
  /** Plain-text fields the user's find bar searches, beside the rich-text fields. */
  findFields?: string[];
  /** Per-person fields agents must never write. */
  viewState?: string[];
  /** Plain writes must use the mapped command instead. */
  guardedFields?: Record<string, string>;
  actions?: ToolActionDeclaration[];
}

export interface InlineToolDescription {
  summary: string;
  effect:
    | { mark: string; value: BlokSchema }
    | { marks: string[]; value: BlokSchema }
    | { embed: string; value: BlokSchema }
    | { clears: 'marks' };
}

export interface BlockTuneDescription {
  summary: string;
  /** Null when the tune saves nothing. */
  data: BlokSchema | null;
}

/** Pure and synchronous; config only narrows the schema. Output must round-trip as JSON. */
export type DescribeBlockTool = (config: ToolConfig) => BlockToolDescription;

export interface ToolActionContext {
  /** The registry key this action runs under. A create action inserts this type. */
  tool: string;
  block?: { id: string; type: string; data: Readonly<Record<string, unknown>>; children: readonly string[] };
  read(id: string): { id: string; type: string; data: unknown; parentId: string | null; children: readonly string[] } | null;
  /** `copy`: the data is a copy of stored blocks, kept as stored instead of read as agent input. Only pass data you got from `read`, never model args: it skips the mark checks and the unsafe-URL check. */
  /** `checked`: the blocks are the agent's own, so block.insert's checks apply (insertable, no host-prepared block, the tools' write checks). */
  insert(input: { type: string; id?: string; data?: Record<string, unknown>; parentId?: string | null; position?: BlockPosition; children?: InsertSpec[]; copy?: boolean; checked?: boolean }): string;
  /** Null and undefined remove a key. */
  update(id: string, patch: Record<string, unknown>): void;
  setRichText(id: string, field: string, value: RichText): void;
  move(id: string, to: { parentId?: string | null; position: BlockPosition }): void;
  remove(id: string, opts?: { withChildren?: boolean }): void;
  newId(): string;
  /** The agent's id, as saved on the blocks it edits. Absent when the runtime has none. */
  actorId?: string;
  /** The batch's time in epoch ms, one value for every command in it. */
  now?: number;
  richText: RichTextHelpers;
  fail(code: 'PRECONDITION_FAILED' | 'INVALID_ARGS', message: string): never;
  /**
   * Stops the batch unless a person approved this change to `block` for this batch.
   * Only the host's approver can approve; nothing in the model's args can.
   */
  requireApproval?(kind: 'database.unlock'): void;
  /**
   * A button's "Show confirmation", put to the person with its own text. Only their yes goes on.
   * `rowId` and `steps` (the steps that will run, as JSON) bind the yes: other steps ask again.
   */
  requireConfirmation?(confirmation: { rowId: string; steps: string; message?: string; confirmLabel?: string; cancelLabel?: string }): void;
  /** A button's host steps (callbacks, notifications), shown to the person as the host gets them. Only their yes runs them. */
  requireHostHooks?(request: {
    rowId: string;
    steps: string;
    hooks: Array<{ kind: 'callback'; name?: string } | { kind: 'notify'; to: string[]; message?: string }>;
  }): void;
  /**
   * A host hook to run once the batch has applied, such as a form's onSubmit. The block's tool
   * runs it (`runAgentHostEffect`). Never for a refused, rolled-back or cancelled batch.
   * Only the editor runs them: declare such an action `runtime: 'editor'`.
   */
  hostEffect?(effect: Record<string, unknown>): void;
}

export interface ToolActionImpl<Args = unknown, Prepared = unknown, Result = unknown> {
  /** Async host work before planning. Writes nothing. */
  prepare?(ctx: { services: Partial<Record<HostService, unknown>> }, args: Args): Promise<Prepared>;
  /** Synchronous. Records writes; reads see earlier writes. */
  run(ctx: ToolActionContext, args: Args, prepared: Prepared | undefined): Result;
}
