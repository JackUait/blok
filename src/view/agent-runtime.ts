import { onlyReads } from '../shared/agent/markdown-parts';
import type { AgentContract, BlokCustomToolsFile, BlokToolManifest, HostService, ManifestOverrides } from '../../types';
import type { AgentWarning } from '../../types/agent';
import type { SanitizerConfig, ToolSanitizerConfig } from '../../types/configs/sanitizer-config';
import type { OutputBlockData, OutputData } from '../../types/data-formats/output-data';
import type { RichText } from '../../types/rich-text';
import { getBlokVersion } from '../components/utils/version';
import { markdownToBlocksWithReport } from '../markdown';
import { COMMANDS } from '../shared/agent/commands';
import { buildBuiltInSnapshot } from '../shared/built-in-snapshot';
import { runtimesWithCustomTools, snapshotWithCustomTools } from '../shared/custom-tools-file';
import type { AgentPorts } from '../shared/agent/types';
import { hasPassed, hold, notePassed, placesToCheck } from '../shared/held-values';
import { mintId } from '../shared/mint-id';
import { protectPageReferenceAnchor } from '../shared/page-reference';
import { outputBlocksToHtml, outputBlocksToSegments } from '../shared/rich-text/block-data';
import { isRichText } from '../shared/rich-text/guards';
import { segmentsToHtml } from '../shared/rich-text/segments-to-html';
import { BUILT_IN_TOOL_RUNTIMES } from '../shared/tool-actions';
import type { ToolRuntimeRegistry } from '../shared/tool-actions/runtime';
import { buildAgentContract, buildToolManifest } from '../shared/tool-manifest';
import { createRuleMerger, isPlaintextRule, walkPlain, walkSanitize, type StringCleaner } from '../shared/sanitize-walk';
import { blocksToMarkdownWithReport, treesToMarkdownPart } from './blocks-to-markdown';
import { joinMarkdownParts } from '../markdown/blocks-to-markdown-core';
import type { MarkdownDegradation, MarkdownPart } from '../markdown/blocks-to-markdown-core';
import type { MarkdownInParts } from '../shared/agent/markdown-parts';
import { htmlToSegmentsNode } from './rich-text-node';
import { needsSanitizing, sanitizeHtmlFragment, stripUnsafeUrlsFragment } from './sanitize';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

const keepPageReferences = (effective: SanitizerConfig): SanitizerConfig => {
  const anchorRule = effective.a;

  return anchorRule !== undefined && anchorRule !== false && typeof anchorRule !== 'string'
    ? { ...effective, a: protectPageReferenceAnchor(anchorRule) }
    : effective;
};

/** One per set of ports: the rules of a tool are merged with the global ones once, not for every field. */
const createHeadlessCleaner = (): StringCleaner => {
  const mergeRules = createRuleMerger(keepPageReferences);

  return (value, rule, globalRules) => {
    if (isPlaintextRule(rule) || !needsSanitizing(value)) {
      return value;
    }

    const effective = mergeRules(rule, globalRules);

    return effective === null ? stripUnsafeUrlsFragment(value) : sanitizeHtmlFragment(value, effective);
  };
};

// needsSanitizing, for the JSON text of many strings: it writes a carriage return and a null character as escapes.
const NEEDS_CLEANING = /[<>&\u00A0]|\\r|\\u0000/;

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

const isObject = (value: unknown): value is Record<string, unknown> | unknown[] => typeof value === 'object' && value !== null;

/** Holds a value the sanitizer made, and knows it as clean if it came out as it went in. */
const holdCleaned = (cleaned: unknown, given: unknown, check: unknown): void => {
  if (isObject(cleaned)) {
    hold(cleaned);
    if (JSON.stringify(cleaned) === JSON.stringify(given)) {
      notePassed(cleaned, check);
    }
  }
};

/**
 * The list, each row cleaned, for the document to hold. A held row or cell that came out as it
 * went in is not cleaned again under the same `check`.
 */
const cleanRows = (list: readonly unknown[], check: unknown, clean: (row: unknown) => unknown): unknown[] => {
  const known = (value: unknown): boolean => isObject(value) && hasPassed(value, check);
  const cleanCell = (cell: unknown): unknown => {
    const row = clean([cell]);
    const cleaned: unknown = isArray(row) ? row[0] : null;

    holdCleaned(cleaned, cell, check);

    return cleaned;
  };
  const cleanCells = (row: readonly unknown[], places: readonly number[]): unknown[] => {
    const cells = [...row];

    for (const place of places) {
      cells[place] = cleanCell(row[place]);
    }
    hold(cells);
    if (places.every(place => known(cells[place]))) {
      notePassed(cells, check);
    }

    return cells;
  };
  const cleanRow = (row: unknown): unknown => {
    const cleaned = clean(row);

    holdCleaned(cleaned, row, check);
    if (isArray(cleaned) && known(cleaned)) {
      cleaned.filter(isObject).forEach((cell) => {
        hold(cell);
        notePassed(cell, check);
      });
    }

    return cleaned;
  };
  const cleanedList = list.map((row) => {
    if (known(row)) {
      return row;
    }

    const places = isArray(row) ? placesToCheck(row, check) : [];

    return isArray(row) && places.length < row.length ? cleanCells(row, places) : cleanRow(row);
  });

  hold(cleanedList);

  return cleanedList;
};

const markdownAnswer = ({ markdown, warnings }: { markdown: string; warnings: MarkdownDegradation[] }): { markdown: string; warnings: AgentWarning[] } => ({
  markdown,
  warnings: warnings.map((item): AgentWarning => ({
    code: 'MARKDOWN_DEGRADED',
    message: `${item.construct} ${item.action}: ${item.detail}`,
  })),
});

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
  const keys = new Map<string, Record<string, never>>();
  // What a row passed: these ports' rules for one field of one type.
  const keyOf = (type: string, field: string): unknown => {
    const name = JSON.stringify([type, field]);
    const key = keys.get(name) ?? {};

    keys.set(name, key);

    return key;
  };

  const markdownInParts: MarkdownInParts<MarkdownPart> = {
    write: blocks => treesToMarkdownPart(outputBlocksToHtml(blocks, input.richTextFieldsFor)),
    join: (parts) => {
      const joined = joinMarkdownParts(parts);

      return joined === undefined ? undefined : markdownAnswer(joined);
    },
  };

  return {
    htmlToSegments: htmlToSegmentsNode,
    sanitizeBlockData: (type, data, held = false) => {
      const rich = input.richTextFieldsFor(type);
      const html = Object.fromEntries(Object.entries(data).map(([key, value]): [string, unknown] =>
        [key, rich.includes(key) && isRichText(value) ? segmentsToHtml(value) : value]));
      const rules = input.sanitizeFor(type) ?? NO_RULES;
      const noRules = Object.keys(rules).length === 0 && Object.keys(global).length === 0;
      const cleanAll = (value: Record<string, unknown>): unknown => {
        if (noRules) {
          return urlsOnly(value);
        }

        return NEEDS_CLEANING.test(JSON.stringify(value)) ? walkSanitize(value, rules, global, cleanHeadless) : walkPlain(value);
      };
      const rows = held ? Object.entries(html).filter((entry): entry is [string, unknown[]] => entry[0] !== '__proto__' && isArray(entry[1]) && entry[1].some(isArray)) : [];
      const others = rows.length === 0 ? html : { ...html, ...Object.fromEntries(rows.map(([key]) => [key, null])) };
      const cleaned = cleanAll(others);

      if (!isRecord(cleaned)) {
        throw new Error('Expected sanitized block data');
      }
      rows.forEach(([key, list]) => {
        cleaned[key] = cleanRows(list, keyOf(type, key), row => {
          const alone = cleanAll({ [key]: [row] });
          const back = isRecord(alone) ? alone[key] : undefined;

          return isArray(back) ? back[0] : null;
        });
      });

      return Object.fromEntries(Object.entries(cleaned).map(([key, value]): [string, unknown] =>
        [key, rich.includes(key) && typeof value === 'string' ? htmlToSegmentsNode(value) : value]));
    },
    keepsText: (type, field) => {
      const rules = input.sanitizeFor(type) ?? NO_RULES;

      return Object.hasOwn(rules, field) && rules[field] === 'plaintext';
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
    blocksToMarkdown: onlyReads(
      doc => markdownAnswer(blocksToMarkdownWithReport({ ...doc, blocks: outputBlocksToHtml(doc.blocks, input.richTextFieldsFor) })),
      markdownInParts
    ),
    newId: input.newId ?? (() => mintId()),
    ...(input.openPageDocument !== undefined && { openPageDocument: input.openPageDocument }),
    ...(input.createPageDocument !== undefined && { createPageDocument: input.createPageDocument }),
    ...(input.media !== undefined && { media: { ...input.media, sanitizeFor: input.sanitizeFor } }),
  };
};

export const loadStoredDocument = (
  doc: OutputData,
  richTextFieldsFor: (type: string) => string[],
  read: (html: string) => RichText = htmlToSegmentsNode,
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

  return { ...doc, blocks: outputBlocksToSegments(blocks, richTextFieldsFor, read) };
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
