import type { AgentMcpConfig } from '../../../../types/api/agent';
import type { BlokCustomToolsFile, ManifestOverrides, SnapshotBlock, ToolRegistrySnapshot } from '../../../../types/tool-manifest';
import { readCustomToolsFile } from '../../../shared/custom-tools-file';
import { BUILT_IN_RUNTIME_PARTS } from '../../../shared/tool-actions';
import { structuralDataSchema } from '../../../shared/tool-manifest';
import { BUILT_IN_BLOCK_STATICS, BUILT_IN_INLINE_STATICS } from '../../../shared/tool-descriptions/built-in-statics';
import { BUILT_IN_TUNE_DESCRIPTIONS } from '../../../shared/tool-descriptions/inline';
import { runtimePartsOwnerOf } from '../../tools/runtime-parts-owner';
import type { ToolsLike } from '../../tools/registry-snapshot';

type CustomBlock = BlokCustomToolsFile['blocks'][number];
type CustomInline = NonNullable<BlokCustomToolsFile['inlineTools']>[number];

const BUILT_IN_BLOCKS = new Set(Object.keys(BUILT_IN_BLOCK_STATICS));
const BUILT_IN_INLINE = new Set(Object.keys(BUILT_IN_INLINE_STATICS));
const BUILT_IN_TUNES = new Set(Object.keys(BUILT_IN_TUNE_DESCRIPTIONS));

/*
 * Built-ins whose class must carry the runtime-parts brand: agent-runtime-parts-editor-parity-law
 * fails when one of their parts does not reach the editor, and the brand is how it gets there.
 * Under such a name, a class without the brand is the host's own.
 */
const BRANDED = new Set(Object.entries(BUILT_IN_RUNTIME_PARTS)
  .filter(([, parts]) => Object.keys(parts).some(key => key !== 'actions'))
  .map(([name]) => name));

/** Plain JSON: a function rule would vanish on the way to the file. */
const isJson = (value: unknown): boolean => {
  if (typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number' || value === null) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJson);
  }

  return typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(isJson);
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The name blok-mcp knows this class by, when it is another built-in than `name`. */
const aliasOf = (name: string, owner: string | undefined): string | undefined =>
  owner !== undefined && owner !== name && BUILT_IN_BLOCKS.has(owner) ? owner : undefined;

const isHostBlock = (name: string, owner: string | undefined): boolean => {
  if (!BUILT_IN_BLOCKS.has(name)) {
    return true;
  }

  return owner === undefined ? BRANDED.has(name) : owner !== name;
};

const customBlock = (block: SnapshotBlock, sanitize: unknown, warnings: string[]): CustomBlock => {
  const { statics } = block;
  const keepsSanitize = Object.keys(sanitize ?? {}).length > 0 && isJson(sanitize);

  if (!keepsSanitize && Object.keys(sanitize ?? {}).length > 0) {
    warnings.push(`Block "${block.name}": its sanitize rules are functions, which a file cannot hold. blok-mcp uses its rich text rules instead.`);
  }

  return {
    name: block.name,
    description: block.description === null
      ? { summary: statics.toolbox[0]?.previewCaption ?? `Custom block ${block.name}`, data: structuralDataSchema(statics.richTextFields) }
      : clone(block.description),
    statics: clone(statics),
    ...(keepsSanitize ? { sanitize: clone(sanitize) as CustomBlock['sanitize'] } : {}),
  };
};

const customInline = (name: string, title: string, sanitize: unknown, warnings: string[]): CustomInline | null => {
  const erased = `blok-mcp will erase its marks when an agent writes the text.`;

  if (!isJson(sanitize)) {
    warnings.push(`Inline tool "${name}": its sanitize rules are functions, which a file cannot hold. ${erased}`);

    return null;
  }
  const entry: CustomInline = { name, title, sanitize: clone(sanitize) as CustomInline['sanitize'] };

  try {
    readCustomToolsFile({ formatVersion: 1, blocks: [], inlineTools: [entry] });
  } catch (error) {
    warnings.push(`Inline tool "${name}": ${error instanceof Error ? error.message : String(error)}. ${erased}`);

    return null;
  }

  return entry;
};

/**
 * The --manifest and --manifest-overrides files that make blok-mcp serve the tools this editor has.
 * @param tools - the editor's tool registry
 * @param snapshot - snapshotFromTools of the same registry
 * @param overrides - the editor's agent.overrides
 */
export const mcpConfigFrom = (tools: ToolsLike, snapshot: ToolRegistrySnapshot, overrides: ManifestOverrides = {}): AgentMcpConfig => {
  const warnings: string[] = [];
  const blocks: CustomBlock[] = [];

  for (const block of snapshot.blocks) {
    const adapter = tools.blockTools.get(block.name);
    const owner = adapter === undefined ? undefined : runtimePartsOwnerOf(adapter.toolClass);
    const alias = aliasOf(block.name, owner);

    if (alias !== undefined) {
      warnings.push(`Block "${block.name}" is the built-in "${alias}" under another name. blok-mcp serves it as a custom block: agents can write its fields, but its built-in actions and checks do not run.`);
    }
    if (isHostBlock(block.name, owner)) {
      blocks.push(customBlock(block, adapter?.sanitizeConfig, warnings));
    }
  }

  const inlineTools = snapshot.inlineTools.flatMap((tool) => {
    const adapter = tools.inlineTools.get(tool.name);

    if (BUILT_IN_INLINE.has(tool.name) || adapter?.isInternal === true) {
      return [];
    }
    const entry = customInline(tool.name, tool.title, adapter?.sanitizeConfig ?? {}, warnings);

    return entry === null ? [] : [entry];
  });

  const served = new Set([
    ...snapshot.blocks.map(block => block.name),
    ...snapshot.inlineTools.map(tool => tool.name),
    ...snapshot.tunes.map(tune => tune.name),
  ]);
  // One override hides every tool of that name, so a served name is never hidden.
  const absent = [...BUILT_IN_BLOCKS, ...BUILT_IN_INLINE, ...BUILT_IN_TUNES].filter(name => !served.has(name));
  const merged: ManifestOverrides = clone(overrides);

  for (const name of absent) {
    merged[name] = { ...merged[name], hidden: true };
  }

  return {
    manifest: { formatVersion: 1, blocks, ...(inlineTools.length > 0 ? { inlineTools } : {}) },
    overrides: merged,
    warnings,
  };
};
