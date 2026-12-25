import type { AgentContract, BlokCustomToolsFile, BlokToolManifest, HostService, ManifestOverrides } from '../../types';
import type { AgentWarning } from '../../types/agent';
import type { SanitizerConfig, ToolSanitizerConfig } from '../../types/configs/sanitizer-config';
import type { OutputBlockData, OutputData } from '../../types/data-formats/output-data';
import { getBlokVersion } from '../components/utils/version';
import { markdownToBlocksWithReport } from '../markdown';
import { COMMANDS } from '../shared/agent/commands';
import { buildBuiltInSnapshot } from '../shared/built-in-snapshot';
import { runtimesWithCustomTools, snapshotWithCustomTools } from '../shared/custom-tools-file';
import type { AgentPorts } from '../shared/agent/types';
import { mintId } from '../shared/mint-id';
import { protectPageReferenceAnchor } from '../shared/page-reference';
import { outputBlocksToHtml, outputBlocksToSegments } from '../shared/rich-text/block-data';
import { isRichText } from '../shared/rich-text/guards';
import { segmentsToHtml } from '../shared/rich-text/segments-to-html';
import { BUILT_IN_TOOL_RUNTIMES } from '../shared/tool-actions';
import type { ToolRuntimeRegistry } from '../shared/tool-actions/runtime';
import { buildAgentContract, buildToolManifest } from '../shared/tool-manifest';
import { getEffectiveRuleForString, isPlaintextRule, walkSanitize, type DeepSanitizerRule, type StringCleaner } from '../shared/sanitize-walk';
import { blocksToMarkdownWithReport } from './blocks-to-markdown';
import { htmlToSegmentsNode } from './rich-text-node';
import { needsSanitizing, sanitizeHtmlFragment, stripUnsafeUrlsFragment } from './sanitize';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

const effectiveRuleFor = (rule: DeepSanitizerRule, globalRules: SanitizerConfig): SanitizerConfig | null => {
  const effective = getEffectiveRuleForString(rule, globalRules);
  const anchorRule = effective?.a;

  return anchorRule !== undefined && anchorRule !== false && typeof anchorRule !== 'string'
    ? { ...effective, a: protectPageReferenceAnchor(anchorRule) }
    : effective;
};

/** One per set of ports: the rules of a tool are merged with the global ones once, not for every field. */
const createHeadlessCleaner = (): StringCleaner => {
  const merged = new Map<DeepSanitizerRule, SanitizerConfig | null>();

  return (value, rule, globalRules) => {
    if (isPlaintextRule(rule) || !needsSanitizing(value)) {
      return value;
    }

    const effective = merged.has(rule) ? merged.get(rule) ?? null : effectiveRuleFor(rule, globalRules);

    merged.set(rule, effective);

    return effective === null ? stripUnsafeUrlsFragment(value) : sanitizeHtmlFragment(value, effective);
  };
};

// One object: the cleaner remembers rules by identity.
const NO_RULES: ToolSanitizerConfig = {};

const urlsOnly = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return stripUnsafeUrlsFragment(value);
  }
  if (isArray(value)) {
    return value.map(urlsOnly);
  }
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]): [string, unknown] => [key, urlsOnly(item)]));
  }

  return value;
};

export const createHeadlessPorts = (input: {
  sanitizeFor(type: string): ToolSanitizerConfig | undefined;
  richTextFieldsFor(type: string): string[];
  globalSanitizer?: SanitizerConfig;
  openPageDocument?: AgentPorts['openPageDocument'];
  createPageDocument?: AgentPorts['createPageDocument'];
  newId?: () => string;
  media?: AgentPorts['media'];
}): AgentPorts => {
  const global = input.globalSanitizer ?? {};
  const cleanHeadless = createHeadlessCleaner();

  return {
    htmlToSegments: htmlToSegmentsNode,
    sanitizeBlockData: (type, data) => {
      const rich = input.richTextFieldsFor(type);
      const html = Object.fromEntries(Object.entries(data).map(([key, value]): [string, unknown] =>
        [key, rich.includes(key) && isRichText(value) ? segmentsToHtml(value) : value]));
      const rules = input.sanitizeFor(type) ?? NO_RULES;
      const cleaned = Object.keys(rules).length === 0 && Object.keys(global).length === 0
        ? urlsOnly(html)
        : walkSanitize(html, rules, global, cleanHeadless);

      if (!isRecord(cleaned)) {
        throw new Error('Expected sanitized block data');
      }

      return Object.fromEntries(Object.entries(cleaned).map(([key, value]): [string, unknown] =>
        [key, rich.includes(key) && typeof value === 'string' ? htmlToSegmentsNode(value) : value]));
    },
    markdownToBlocks: async (md) => {
      const { blocks, warnings } = await markdownToBlocksWithReport(md);

      return {
        blocks: outputBlocksToSegments(blocks, input.richTextFieldsFor, htmlToSegmentsNode),
        warnings: warnings.map((item): AgentWarning => ({
          code: 'MARKDOWN_DEGRADED',
          message: `${item.construct} ${item.action}: ${item.detail}`,
        })),
      };
    },
    blocksToMarkdown: (doc) => {
      const blocks = outputBlocksToHtml(doc.blocks, input.richTextFieldsFor);
      const { markdown, warnings } = blocksToMarkdownWithReport({ ...doc, blocks });

      return {
        markdown,
        warnings: warnings.map((item): AgentWarning => ({
          code: 'MARKDOWN_DEGRADED',
          message: `${item.construct} ${item.action}: ${item.detail}`,
        })),
      };
    },
    newId: input.newId ?? (() => mintId()),
    ...(input.openPageDocument !== undefined && { openPageDocument: input.openPageDocument }),
    ...(input.createPageDocument !== undefined && { createPageDocument: input.createPageDocument }),
    ...(input.media !== undefined && { media: { ...input.media, sanitizeFor: input.sanitizeFor } }),
  };
};

export const loadStoredDocument = (
  doc: OutputData,
  richTextFieldsFor: (type: string) => string[],
): OutputData => {
  const reserved = new Set<string>();
  const reserve = (value: unknown): void => {
    if (typeof value === 'string' && value !== '') {
      reserved.add(value);
    }
  };
  const reserveTableRow = (row: unknown): void => {
    if (!isArray(row)) {
      return;
    }
    for (const cell of row) {
      if (isRecord(cell) && isArray(cell.blocks)) {
        cell.blocks.forEach(reserve);
      }
    }
  };

  // Reserve dangling references too, so repairs cannot create their targets.
  for (const block of doc.blocks) {
    reserve(block.id);
    reserve(block.parent);
    block.content?.forEach(reserve);

    if (block.type !== 'table' || !isArray(block.data.content)) {
      continue;
    }
    for (const row of block.data.content) {
      reserveTableRow(row);
    }
  }

  const seen = new Set<string>();
  const blocks = doc.blocks.map((block): OutputBlockData => {
    const original = block.id;

    if (typeof original === 'string' && original !== '' && !seen.has(original)) {
      seen.add(original);

      return block;
    }

    const candidate = { id: mintId() };

    while (candidate.id === '' || reserved.has(candidate.id)) {
      candidate.id = mintId();
    }
    const { id } = candidate;

    reserved.add(id);
    seen.add(id);

    const repaired = { ...block, id };

    // A duplicate's self-parent must not become a link to the first record.
    if (typeof original === 'string' && original !== '' && block.parent === original) {
      delete repaired.parent;
    }

    return repaired;
  });

  return { ...doc, blocks: outputBlocksToSegments(blocks, richTextFieldsFor, htmlToSegmentsNode) };
};

/** What the tool manifest is built from. */
export interface HeadlessManifestInput {
  customTools?: BlokCustomToolsFile;
  overrides?: ManifestOverrides;
  services?: HostService[];
}

export const buildHeadlessManifest = (input: HeadlessManifestInput): BlokToolManifest => buildToolManifest(
  snapshotWithCustomTools(buildBuiltInSnapshot({ blokVersion: getBlokVersion(), services: input.services ?? [] }), input.customTools),
  input.overrides
);

export const createHeadlessAgentSetup = (options: HeadlessManifestInput & {
  /** buildHeadlessManifest's answer for these same options, when the caller has it. */
  manifest?: BlokToolManifest;
  runtime?: 'node' | 'jint' | 'node-live' | 'csharp-live';
  globalSanitizer?: SanitizerConfig;
  openPageDocument?: AgentPorts['openPageDocument'];
  /** Block types the host prepares itself; pass the matching port to the session. */
  prepares?: readonly string[];
  carriesHistory?: boolean;
  /** The versionHistory service passed to the session can restore. */
  restores?: boolean;
  /** The versionHistory service can preview a restore. Absent: as `restores`. */
  previews?: boolean;
  /** The uploader service passed to the session has uploadByFile. */
  uploadsFiles?: boolean;
  /** False: the host keeps comments in its own system (ContractWhere.comments). */
  comments?: boolean;
} = {}): {
  contract: AgentContract;
  tools: ToolRuntimeRegistry;
  ports: AgentPorts;
  richTextFieldsFor(type: string): string[];
} => {
  const services = options.services ?? [];
  const manifest = options.manifest ?? buildHeadlessManifest(options);
  const contract = buildAgentContract(manifest, COMMANDS, {
    runtime: options.runtime ?? 'node', services, ...(options.prepares !== undefined && { prepares: options.prepares }),
    ...(options.carriesHistory === true && { carriesHistory: true }),
    ...(options.restores === true && { restores: true }),
    ...(options.previews !== undefined && { previews: options.previews }),
    ...(options.uploadsFiles === true && { uploadsFiles: true }),
    ...(options.comments === false && { comments: false }),
  });
  const tools = runtimesWithCustomTools(BUILT_IN_TOOL_RUNTIMES, options.customTools);
  // The first entry of a name counts, as in `find`.
  const richTextFields = new Map([...manifest.blocks].reverse().map(entry => [entry.name, entry.richTextFields]));
  const richTextFieldsFor = (type: string): string[] => richTextFields.get(type) ?? [];
  const ports = createHeadlessPorts({
    sanitizeFor: type => tools.get(type)?.sanitize,
    richTextFieldsFor,
    globalSanitizer: options.globalSanitizer,
    openPageDocument: options.openPageDocument,
  });

  return { contract, tools, ports, richTextFieldsFor };
};

export type { OutputBlockData };
