import type { HostService, ManifestOverrides } from '../../types';
import type { LooseOutputBlockData, LooseOutputData, OutputBlockData, OutputData } from '../../types/data-formats/output-data';
import type { AgentActor, AgentApprovalRequest, AgentApprover, AgentBatch, AgentError, AgentRestorePreview, AgentResult, AgentVersion, AgentVersionHistory } from '../../types/agent';
// Imported by file rather than through `src/components/utils`: the barrel
// reaches the DOM, this module does not.
import { getBlokVersion } from '../components/utils/version';
import { markdownToBlocksWithReport } from '../markdown';
import { pagesInsert } from '../agent/guidance';
import { approvalKey } from '../shared/agent/approval';
import { COMMANDS } from '../shared/agent/commands';
import { createDocumentAgentSession, revisionOf } from '../shared/agent/document-session';
import { carriedHistory } from '../shared/agent/carried-history';
import { deepEqual } from '../shared/deep-equal';
import { AgentFailure, failure } from '../shared/agent/errors';
import { readOnlyPreview } from '../shared/agent/version-history';
import type { AgentPorts } from '../shared/agent/types';
import { buildBuiltInSnapshot } from '../shared/built-in-snapshot';
import { readCustomToolsFile, snapshotWithCustomTools } from '../shared/custom-tools-file';
import { approvalQuestion, canElicit, elicitationApprover, readInputResponse } from '../shared/mcp/approval';
import { isWriteBatch, surfaceError } from '../shared/mcp/errors';
import { errorOutcome, modelFixable } from '../shared/mcp/calls';
import { useHostHash, useHostNesting, useHostSortKeys } from '../shared/agent/revision';
import { DocSnapshot } from '../shared/agent/snapshot';
import { savedFileText } from '../shared/mcp/files';
import { tooDeepToSave, useHostDepthScan } from '../shared/mcp/wire-json';
import { buildAgentContract, buildToolManifest, useHostManifestHash } from '../shared/tool-manifest';
import { UPLOAD_FAILED } from '../shared/tool-actions/upload';
import { createHeadlessAgentSetup, createHeadlessPorts, loadStoredDocument } from './agent-runtime';
import { mediaOriginsPort } from './media-port';
import { blocksToHtml } from './blocks-to-html';
import { htmlToBlocksWithReport } from './html-to-blocks';
import { dropOldDocuments, historyOf, isSameState, keepAfter, keepChanged, keepDocument, keepLoaded, keptDocument, nameSteps, withOtherStep } from './kept-documents';
import type { DocumentState } from './kept-documents';
import { mcpContractFor } from './mcp-contracts';
import { contractFlagsOf, hostError, MCP_OPERATIONS } from './mcp-runtime';
import type { MarkdownDegradation } from './blocks-to-markdown';
import { blocksToMarkdownWithReport } from './blocks-to-markdown';
import type { BlocksToPlainTextOptions } from './blocks-to-plain-text';
import { blocksToPlainText, blocksToPlainTextWithReport } from './blocks-to-plain-text';
import { blokDocumentSchema } from './document-schema';
import type { DocumentTextsOptions } from './document-texts';
import { extractTexts, injectTexts } from './document-texts';
import { findRemapProblems, remapPageDocument } from './page-document-remap';
import { pageIndex } from './page-index';
import { htmlToSegmentsNode } from './rich-text-node';
import type { PageIcon, PageInfo } from '../../types/tools/page';
import type { RichText } from '../../types/rich-text';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseRecord = (inputJson: string): Record<string, unknown> => {
  const input: unknown = JSON.parse(inputJson);

  if (!isRecord(input)) {
    throw new TypeError('Blok runtime input must be a JSON object.');
  }

  return input;
};

/**
 * Read one block off the wire, or `undefined` when it is not shaped like a
 * block. A malformed block is skipped rather than thrown on: a caller storing
 * hand-edited documents must not lose a whole article to one bad entry.
 * @param block - the value to read
 */
const readBlock = (block: unknown): LooseOutputBlockData | undefined => {
  if (!isRecord(block) || typeof block.type !== 'string' || block.type === '') {
    return undefined;
  }

  if (block.data !== undefined && block.data !== null && !isRecord(block.data)) {
    return undefined;
  }

  if (block.id !== undefined && block.id !== null && typeof block.id !== 'string') {
    return undefined;
  }

  // The renderer's own wire shape names it `parentId`; a saved document names
  // it `parent`. Both reach this boundary, so both are read.
  const parent = block.parent ?? block.parentId;

  if (parent !== undefined && parent !== null && typeof parent !== 'string') {
    return undefined;
  }

  /**
   * `content[]` is the canonical containment form, and a document may declare
   * containment ONLY that way. Ids that are not strings are left behind rather
   * than costing the whole block — the document model filters them anyway.
   */
  const content = Array.isArray(block.content)
    ? block.content.filter((id): id is string => typeof id === 'string')
    : undefined;

  return {
    type: block.type,
    ...(block.data === undefined ? {} : { data: block.data }),
    ...(block.id === undefined ? {} : { id: block.id }),
    ...(parent === undefined ? {} : { parent }),
    ...(content === undefined ? {} : { content }),
  };
};

/**
 * Read an `htmlToBlocks` request.
 * @param inputJson - the serialized request
 */
const parseHtml = (inputJson: string): string => {
  const input = parseRecord(inputJson);

  if (typeof input.html !== 'string') {
    throw new TypeError('htmlToBlocks input requires an `html` string.');
  }

  return input.html;
};

const parseMarkdown = (inputJson: string): string => {
  const input = parseRecord(inputJson);

  if (typeof input.markdown !== 'string') {
    throw new TypeError('markdownToBlocks input requires a `markdown` string.');
  }

  return input.markdown;
};

/** A parsed document plus the number of blocks that were too malformed to read. */
interface ParsedDocument {
  document: LooseOutputData;
  skipped: number;
}

/**
 * Read a parsed document. Input that is not a document at all still throws —
 * only individual blocks degrade.
 * @param input - the parsed document record
 */
const readDocument = (input: Record<string, unknown>): ParsedDocument => {
  if (!Array.isArray(input.blocks)) {
    throw new TypeError('Document input requires a `blocks` array.');
  }

  const blocks = input.blocks
    .map(readBlock)
    .filter((block): block is LooseOutputBlockData => block !== undefined);

  const icon = readPageIcon(input.icon);

  return {
    document: {
      ...(typeof input.title === 'string' ? { title: input.title } : {}),
      ...(icon === undefined ? {} : { icon }),
      blocks,
    },
    skipped: input.blocks.length - blocks.length,
  };
};

/**
 * Read an export request: the BARE document, or `{ document, title }`. A saved
 * document always has a `blocks` key and a wrapper never does. The flag is read
 * only from a wrapper: a bare document's `title` is the title string itself.
 * @param inputJson - the serialized request
 * @param anyWrapper - plain text took a wrapper before the flag existed. The
 *   HTML and Markdown ops take one only when it carries the boolean flag, so a
 *   `{ document, pages }` sent there is still refused.
 */
const parseExportRequest = (
  inputJson: string,
  anyWrapper = false
): ParsedDocument & { input: Record<string, unknown>; title: boolean } => {
  const input = parseRecord(inputJson);
  const flagged = anyWrapper || typeof input.title === 'boolean';
  const inner = flagged && !Array.isArray(input.blocks) && isRecord(input.document) ? input.document : undefined;

  return {
    ...readDocument(inner ?? input),
    input,
    title: inner !== undefined && input.title === true,
  };
};

/**
 * Describe skipped blocks as one degradation, so a report never grows with the
 * size of the damage.
 * @param skipped - how many blocks could not be read
 */
const skippedBlockWarning = (skipped: number): MarkdownDegradation => ({
  construct: 'block',
  action: 'dropped',
  detail: skipped === 1 ? '1 malformed block was skipped' : `${skipped} malformed blocks were skipped`,
});

/**
 * The translation operations carry options and a translation list beside the
 * document, so their input wraps it rather than being it. Deliberately NOT
 * routed through `readDocument`: it drops a block it cannot read, and
 * `injectTexts` returns the document that gets STORED.
 * @param inputJson - the serialized request
 */
const parseTextsRequest = (inputJson: string): {
  document: unknown;
  texts: string[];
  options: DocumentTextsOptions;
} => {
  const input = parseRecord(inputJson);
  const texts = Array.isArray(input.texts) ? input.texts : [];

  if (texts.some((text) => typeof text !== 'string')) {
    throw new TypeError('injectTexts input requires `texts` to be strings.');
  }

  return {
    document: input.document,
    texts: texts as string[],
    options: { includeCode: input.includeCode === true, title: input.title === true },
  };
};

/**
 * Plain text takes either shape: the BARE document every caller sent before
 * options existed, or an envelope carrying them beside it. A saved document
 * always has a `blocks` key and an envelope never does, so the two are told
 * apart without a version flag.
 * @param inputJson - the serialized request
 */
const parsePlainTextRequest = (inputJson: string): {
  document: LooseOutputData;
  skipped: number;
  options: BlocksToPlainTextOptions;
} => {
  /** Still through `readDocument`: a read-only operation drops a block it cannot read. */
  const { document, skipped, input, title } = parseExportRequest(inputJson, true);

  return {
    document,
    skipped,
    options: { includeHiddenText: input.includeHiddenText === true, title },
  };
};

const hasOwn = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

const readPageIcon = (value: unknown): PageIcon | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }

  if (value.type === 'emoji' && typeof value.value === 'string') {
    return { type: 'emoji', value: value.value };
  }

  return value.type === 'image' && typeof value.url === 'string' ? { type: 'image', url: value.url } : undefined;
};

/**
 * One `pages` entry: JSON `null` is a missing page, a record is metadata, and
 * anything else is as good as unlisted.
 * @param entry - the raw entry
 */
const readPageInfo = (entry: unknown): PageInfo | null | undefined => {
  if (entry === null) {
    return null;
  }

  if (!isRecord(entry)) {
    return undefined;
  }

  const icon = readPageIcon(entry.icon);

  return {
    ...(typeof entry.title === 'string' ? { title: entry.title } : {}),
    ...(icon === undefined ? {} : { icon }),
    ...(entry.access === 'none' ? { access: 'none' as const } : {}),
  };
};

/**
 * The page-aware export operations take ONLY an envelope, and read `pages`
 * only from its root. The shipped `blocksToHtml`/`blocksToMarkdown` stay
 * bare-only, so a document string cannot carry page metadata of its own.
 * @param inputJson - the serialized `{ document, pages }` envelope
 */
const parsePagesRequest = (inputJson: string): ParsedDocument & {
  pageInfo: (pageId: string) => PageInfo | null | undefined;
  pageHref: (pageId: string) => string;
  title: boolean;
} => {
  const input = parseRecord(inputJson);

  if (!isRecord(input.document)) {
    throw new TypeError('Page export input requires a `document` record.');
  }

  const pages = isRecord(input.pages) ? input.pages : {};
  /** Own keys only: `pages.toString` would otherwise answer for an unlisted id. */
  const entry = (pageId: string): unknown => (hasOwn(pages, pageId) ? pages[pageId] : undefined);

  return {
    ...readDocument(input.document),
    title: input.title === true,
    pageInfo: (pageId) => readPageInfo(entry(pageId)),
    pageHref: (pageId) => {
      const raw = entry(pageId);

      return isRecord(raw) && typeof raw.href === 'string' ? raw.href : '';
    },
  };
};

/**
 * The `document` of a page-function envelope, passed on RAW. `readDocument`
 * drops malformed blocks, which would shift every `order` pageIndex reports and
 * lose unknown keys from the document remap returns to be stored.
 * @param input - the parsed envelope
 * @param operation - names the operation in the error
 */
const readRawDocument = (input: Record<string, unknown>, operation: string): LooseOutputData => {
  const document = input.document;

  if (!isRecord(document) || !Array.isArray(document.blocks)) {
    throw new TypeError(`${operation} input requires a \`document\` with a \`blocks\` array.`);
  }

  return document as unknown as LooseOutputData;
};

/**
 * An `{ old: new }` id map. Only own string values count, so a bad value reads
 * as a missing mapping instead of a crash.
 * @param value - the raw map
 * @param name - names the field in the error
 */
const readIdMap = (value: unknown, name: string): Map<string, string> => {
  if (!isRecord(value)) {
    throw new TypeError(`remapPageDocument input requires \`${name}\` to be an object.`);
  }

  return new Map(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
};

/**
 * Bad id maps are the caller's mistake, so they cross the host boundary as
 * data. remapPageDocument would throw a plain Error, which the host reports as
 * an unknown failure.
 * @param inputJson - the serialized `{ document, blockIds, pageIds }` request
 */
const remapPageDocumentResult = (inputJson: string): string => {
  const input = parseRecord(inputJson);
  const document = readRawDocument(input, 'remapPageDocument') as OutputData;
  const ids = { blockIds: readIdMap(input.blockIds, 'blockIds'), pageIds: readIdMap(input.pageIds, 'pageIds') };
  const unmapped = findRemapProblems(document, ids);

  if (unmapped.missingBlockIds.length > 0 || unmapped.duplicateBlockIds.length > 0 || unmapped.idlessBlocks > 0) {
    return JSON.stringify({ unmapped });
  }

  return JSON.stringify({ document: remapPageDocument(document, ids) });
};

/**
 * Wraps its result because the one failure a caller can cause — a translation
 * list that does not match the document — has to cross the host boundary as
 * data. An engine exception would arrive as whatever the host makes of a
 * JavaScript error; a count is a count.
 * @param inputJson - the serialized request
 */
const injectTextsResult = (inputJson: string): string => {
  const { document, texts, options } = parseTextsRequest(inputJson);

  try {
    return JSON.stringify({ document: injectTexts(document, texts, options) });
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }

    return JSON.stringify({
      mismatch: { expected: extractTexts(document, options).length, received: texts.length },
    });
  }
};

interface HtmlField {
  id?: string;
  type: string;
  field: string;
  html: string;
}

/**
 * Read an `htmlFieldsToSegments` batch: a JSON array of fields. Throws on any
 * bad entry rather than skipping it — the server rewrites fields by position,
 * so a dropped entry would shift every later answer onto the wrong field.
 * @param inputJson - the serialized batch
 */
const parseHtmlFields = (inputJson: string): HtmlField[] => {
  const input: unknown = JSON.parse(inputJson);

  if (!Array.isArray(input)) {
    throw new TypeError('htmlFieldsToSegments input must be a JSON array.');
  }

  return input.map((entry: unknown, index): HtmlField => {
    if (
      !isRecord(entry)
      || typeof entry.type !== 'string'
      || typeof entry.field !== 'string'
      || typeof entry.html !== 'string'
      || (entry.id !== undefined && entry.id !== null && typeof entry.id !== 'string')
    ) {
      throw new TypeError(`htmlFieldsToSegments entry ${index} needs string \`type\`, \`field\` and \`html\` (and a string \`id\` if any).`);
    }

    return {
      ...(typeof entry.id === 'string' ? { id: entry.id } : {}),
      type: entry.type,
      field: entry.field,
      html: entry.html,
    };
  });
};

const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

const isStoredBlock = (value: unknown): value is OutputBlockData =>
  isRecord(value)
  && typeof value.type === 'string' && value.type !== ''
  && isRecord(value.data)
  && (value.id === undefined || typeof value.id === 'string')
  && (value.tunes === undefined || isRecord(value.tunes))
  && (value.parent === undefined || typeof value.parent === 'string')
  && (value.content === undefined || (isArray(value.content) && value.content.every(id => typeof id === 'string')))
  && (value.indent === undefined || typeof value.indent === 'number')
  && (value.lastEditedAt === undefined || typeof value.lastEditedAt === 'number')
  && (value.lastEditedBy === undefined || typeof value.lastEditedBy === 'string')
  && (value.createdAt === undefined || typeof value.createdAt === 'number')
  && (value.createdBy === undefined || typeof value.createdBy === 'string');

const isStoredDocument = (value: unknown): value is OutputData =>
  isRecord(value)
  && isArray(value.blocks) && value.blocks.every(isStoredBlock)
  && (value.id === undefined || typeof value.id === 'string')
  && (value.version === undefined || typeof value.version === 'string')
  && (value.time === undefined || typeof value.time === 'number')
  && (value.title === undefined || typeof value.title === 'string')
  && (value.icon === undefined || readPageIcon(value.icon) !== undefined);

const isAgentVersion = (value: unknown): value is AgentVersion =>
  isRecord(value) && typeof value.version === 'string' && Array.isArray(value.actors)
  && (value.savedAt === null || typeof value.savedAt === 'number');

const isAgentActor = (value: unknown): value is AgentActor =>
  isRecord(value)
  && typeof value.id === 'string' && typeof value.name === 'string' && value.kind === 'agent'
  && (value.onBehalfOf === undefined || typeof value.onBehalfOf === 'string')
  && (value.color === undefined || typeof value.color === 'string');

const isBatchEnvelope = (value: unknown): boolean =>
  isRecord(value)
  && isArray(value.commands)
  && value.commands.every(command => isRecord(command)
    && typeof command.name === 'string' && isRecord(command.args)
    && (command.ref === undefined || typeof command.ref === 'string'))
  && (value.expectRevision === undefined || typeof value.expectRevision === 'string');

/**
 * Jint cannot call back into the host, so the host loads what one history
 * read needs before the call: `versions`, `documents` keyed by version (null:
 * no such version), or `failed` with why it could not and the HTTP `status`
 * the history routes would answer, or `retryable` when no answer came (Node's
 * fetch error says so), which decide whether a retry can help.
 * A restore needs both `versions` and its version in `documents`; with
 * `restores: true` Jint checks it and names it as `restore` in the output.
 * A preview needs its version in `previews`: the route's answer, or null for a 404.
 * The host asked the route with the command's own `databases`.
 */
const loadedVersionHistory = (value: unknown, onRestore?: (version: string) => void, readOnly = false): AgentVersionHistory | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const { versions, documents, previews, failed, status, retryable } = value;
  const loaded = (version: string): boolean => isRecord(documents) && Object.hasOwn(documents, version);
  const refuse = (what: string): Promise<never> => Promise.reject(Object.assign(
    new Error(typeof failed === 'string' ? failed : `The host did not load ${what}.`),
    typeof status === 'number' ? { status } : {},
    typeof retryable === 'boolean' ? { retryable } : {}
  ));

  return {
    list: () => Array.isArray(versions) ? Promise.resolve(versions.filter(isAgentVersion)) : refuse('the version list'),
    read: version => isRecord(documents) && loaded(version)
      ? Promise.resolve(isStoredDocument(documents[version]) ? documents[version] : null)
      : refuse(`version "${version}"`),
    previewRestore: version => {
      if (readOnly) {
        return Promise.reject(readOnlyPreview());
      }

      // Only null is no such version; any other body goes on, so the agent refuses it as Node's does.
      return isRecord(previews) && Object.hasOwn(previews, version)
        ? Promise.resolve(previews[version] === null ? null : previews[version] as AgentRestorePreview)
        : refuse(`the restore preview of version "${version}"`);
    },
    // Jint only checks the restore; the host restores the version named in the output.
    ...(onRestore !== undefined && {
      restore: (version: string) => {
        onRestore(version);

        return Promise.resolve(true);
      },
    }),
  };
};

/**
 * `prepares: ['page']`: the C# page target creates page documents, so a page block inserts.
 * An MCP call asks its own contract: blok-mcp's start options decide it.
 */
const createsPages = (input: Record<string, unknown>): boolean => (isRecord(input.mcp)
  ? pagesInsert(mcpSetup(input.mcp).contract)
  : Array.isArray(input.prepares) && input.prepares.includes('page'));

/** A C# room keeps the agent's steps on the server; a stored call has them only when its session sends them. */
const contractWhere = (input: Record<string, unknown>): { runtime: 'jint' | 'csharp-live'; carriesHistory?: true; prepares?: string[]; comments?: false } => ({
  ...(input.runtime === 'csharp-live' ? { runtime: 'csharp-live' as const } : { runtime: 'jint' as const, ...('history' in input && { carriesHistory: true as const }) }),
  ...(createsPages(input) && { prepares: ['page'] }),
  ...(input.comments === false && { comments: false as const }),
});

/**
 * Jint cannot wait on the host, so C# creates the pages first (agentPagesNeeded counts them)
 * and sends their ids as `createdPages`. Each page insert takes the next one, in batch order.
 */
const createdPagesPort = (input: Record<string, unknown>): { port: NonNullable<AgentPorts['createPageDocument']>; unused: string[] } => {
  const unused = Array.isArray(input.createdPages)
    ? input.createdPages.filter((id: unknown): id is string => typeof id === 'string' && id !== '')
    : [];

  return {
    unused,
    port: () => {
      const pageId = unused.shift();

      if (pageId !== undefined) {
        return Promise.resolve({ pageId });
      }
      // The page the host could not make, `{ helper, error }` as mcpErrorAnswer takes it: the executor
      // fails its command with that error, as Node's port throws it.
      if (isRecord(input.createPageFailure)) {
        return Promise.reject(new AgentFailure(hostError(input.createPageFailure)));
      }

      return Promise.reject(failure('STALE', 'The document changed while its new pages were created, so this batch needs more pages than were made. Read it again, then retry.'));
    },
  };
};

/** An AgentError a host sends back; anything else is no error. */
const agentErrorOf = (value: unknown): AgentError | undefined => (
  isRecord(value) && typeof value.code === 'string' && typeof value.message === 'string'
    ? value as unknown as AgentError
    : undefined
);

/** blok-mcp's page-map handle: page.rename and page.setIcon write the page's own document. */
const writesPages = (input: Record<string, unknown>): boolean => isRecord(input.mcp) && input.mcp.pageTitles === 'page-map';

type OpenPage = NonNullable<AgentPorts['openPageDocument']>;

const pageSession = (pageId: string, actor: AgentActor, execute: (batch: unknown) => Promise<AgentResult>): Awaited<ReturnType<OpenPage>> => ({
  id: `page:${pageId}`,
  actor,
  read: () => Promise.reject(new Error('A page target only writes.')),
  describe: () => Promise.reject(new Error('A page target only writes.')),
  execute,
  log: () => [],
  close: () => undefined,
} as unknown as Awaited<ReturnType<OpenPage>>);

/** Counting: each page write the batch asks for, answered as if it succeeded. */
const recordedWritesPort = (writes: { pageId: string; batch: unknown }[]): OpenPage => (pageId, actor) =>
  Promise.resolve(pageSession(pageId, actor, (batch) => {
    writes.push({ pageId, batch });

    return Promise.resolve({ ok: true, revision: '', results: [{}], warnings: [] } as unknown as AgentResult);
  }));

/**
 * Jint cannot wait on the host, so blok-mcp writes the page first (agentPagesNeeded names it)
 * and sends what happened as `pageWrites`: the inner result, or the error opening it raised.
 */
const pageWritesPort = (input: Record<string, unknown>): OpenPage => {
  const outcomes = Array.isArray(input.pageWrites) ? input.pageWrites.filter(isRecord) : [];

  return (pageId, actor) => {
    const next = outcomes.shift();

    if (next === undefined || next.pageId !== pageId) {
      return Promise.reject(failure('STALE', 'The document changed while its page was written. Read it again, then retry.'));
    }
    const opened = agentErrorOf(next.error);

    // As src/mcp/page-titles.ts: an open that failed names the page.
    if (opened !== undefined) {
      return Promise.reject(new AgentFailure({ ...opened, details: { ...opened.details, pageId } }));
    }

    return Promise.resolve(pageSession(pageId, actor, () => Promise.resolve(next.result as AgentResult)));
  };
};

/** A created page the batch did not point at: the batch fails, and the host is told to clean it up. */
const withUnusedPages = (result: AgentResult, unused: readonly string[]): AgentResult => {
  if (unused.length === 0) {
    return result;
  }
  const stranded = unused.map(pageId => ({ command: 'block.insert', type: 'page', prepared: { pageId } }));

  if (!result.ok && result.error.code === 'ORPHANED_SIDE_EFFECT') {
    const orphaned: readonly unknown[] = Array.isArray(result.error.details?.orphaned) ? result.error.details.orphaned : [];

    return { ...result, error: { ...result.error, details: { ...result.error.details, orphaned: [...orphaned, ...stranded] } } };
  }
  const cause = result.ok
    ? failure('STALE', 'The document changed while its new pages were created, so this batch needed fewer pages than were made. Read it again, then retry.').error
    : result.error;

  return {
    ok: false,
    ...(result.revision !== undefined && { revision: result.revision }),
    error: failure('ORPHANED_SIDE_EFFECT', `The batch failed after the host did work for it (${cause.message}). Clean up the listed items.`, {
      details: { orphaned: stranded, cause },
    }).error,
    warnings: result.warnings,
  };
};

/** What a host upload answers stand for, in the order the batch asks them. */
type HostUpload =
  | { op: 'readLocal'; path: string; maxBytes: number }
  | { op: 'uploadByFile'; fileName: string; type: string; size: number; kind: string; tool: string; data?: string; local?: number }
  | { op: 'uploadByUrl'; url: string; kind: string; tool: string };

/** Jint and goja have no File: the prepare step only builds one to hand it to the uploader. */
class HostFile {
  public readonly name: string;
  public readonly type: string;
  public readonly size: number;

  constructor(parts: readonly unknown[], name: string, options?: { type?: string }) {
    this.name = name;
    this.type = options?.type ?? '';
    this.size = parts.reduce((sum: number, part) => sum + (part instanceof Uint8Array ? part.byteLength : 0), 0);
  }
}

/** Raised when the host must run the next upload call before this batch can go on. */
class HostUploadNeeded extends Error {}

const isAgentErrorRecord = (value: unknown): value is AgentError =>
  isRecord(value) && typeof value.code === 'string' && typeof value.message === 'string' && typeof value.retryable === 'boolean';

/**
 * The host's uploader where the engine cannot wait on the host. Each call takes the next of
 * `uploads.answers`, in call order; past the last one it is kept as the call the host runs next,
 * and the batch stops. The host runs it and sends the batch again with one more answer.
 *
 * Bytes stay with the host: base64 data and local reads become stand-ins of the right length for
 * the size checks, and the upload names its source. A prepare step reads its bytes just before it
 * uploads them, and prepare steps run one at a time, so the last stand-in is the upload's.
 */
const replayUploader = (uploads: Record<string, unknown>): { service: Record<string, unknown>; next: () => HostUpload | undefined } => {
  if (typeof Reflect.get(globalThis, 'File') !== 'function') {
    Reflect.set(globalThis, 'File', HostFile);
  }
  const answers = Array.isArray(uploads.answers) ? uploads.answers : [];
  const state: { at: number; next?: HostUpload; source?: { data: string } | { local: number } } = { at: 0 };
  const limits = isRecord(uploads.limits) ? uploads.limits : {};
  const ask = (call: HostUpload): Record<string, unknown> => {
    if (state.at >= answers.length) {
      state.next = call;
      throw new HostUploadNeeded('blok: the host runs this upload first');
    }
    const answer: unknown = answers[state.at];

    state.at += 1;
    if (isRecord(answer) && isAgentErrorRecord(answer.failure)) {
      throw new AgentFailure(answer.failure);
    }
    // The host logs its own error: the text may name its internals.
    if (isRecord(answer) && typeof answer.error === 'string') {
      throw failure('TOOL_ACTION_FAILED', UPLOAD_FAILED);
    }

    return isRecord(answer) ? answer : {};
  };
  const asked = (call: HostUpload): Promise<Record<string, unknown>> => Promise.resolve().then(() => ask(call));
  const service: Record<string, unknown> = {
    limits: (kind: string) => limits[kind],
    decodeBase64: (data: string) => {
      state.source = { data };

      return new Uint8Array(Math.floor(data.replace(/=+$/, '').length * 3 / 4));
    },
    uploadByFile: (file: { name: string; type: string; size: number }, ctx: { kind: string; tool?: string }) => {
      const source = state.source;

      state.source = undefined;

      return asked({ op: 'uploadByFile', fileName: file.name, type: file.type, size: file.size, kind: ctx.kind, tool: ctx.tool ?? ctx.kind, ...source });
    },
    ...(uploads.root === true && {
      readLocal: (path: string, maxBytes: number) => {
        const local = state.at;

        return asked({ op: 'readLocal', path, maxBytes }).then((read) => {
          const size = typeof read.size === 'number' && Number.isSafeInteger(read.size) && read.size >= 0 ? read.size : 0;

          state.source = { local };

          return { bytes: new Uint8Array(size), name: typeof read.name === 'string' ? read.name : '' };
        });
      },
    }),
    ...(uploads.byUrl === true && {
      uploadByUrl: (url: string, ctx: { kind: string; tool?: string }) => asked({ op: 'uploadByUrl', url, kind: ctx.kind, tool: ctx.tool ?? ctx.kind }),
    }),
  };

  return { service, next: () => state.next };
};

interface ServerSetup {
  contract: ReturnType<typeof createHeadlessAgentSetup>['contract'];
  tools: ReturnType<typeof createHeadlessAgentSetup>['tools'];
  ports: AgentPorts;
  richTextFieldsFor(type: string): string[];
  restores: boolean;
}

/** The server's own call: its services, custom tools and runtime tag. */
const buildServerSetup = (input: Record<string, unknown>): ServerSetup => {
  const customTools = input.customTools === undefined ? undefined : readCustomToolsFile(input.customTools);
  const services = Array.isArray(input.services)
    ? input.services.filter((service: unknown): service is HostService =>
      service === 'uploader' || service === 'linkMetadata' || service === 'pageBackend' || service === 'host'
      || service === 'versionHistory')
    : [];
  const overrides: ManifestOverrides = Object.fromEntries(
    Object.entries(isRecord(input.overrides) ? input.overrides : {})
      .filter((entry): entry is [string, ManifestOverrides[string]] => {
        const override = entry[1];

        return isRecord(override)
          && (override.hidden === undefined || typeof override.hidden === 'boolean')
          && (override.guidance === undefined || typeof override.guidance === 'string')
          && (override.hiddenActions === undefined || (Array.isArray(override.hiddenActions)
            && override.hiddenActions.every((action: unknown) => typeof action === 'string')));
      })
  );
  const restores = input.restores === true;

  return { ...createHeadlessAgentSetup({ customTools, overrides, services, ...contractWhere(input), restores }), restores };
};

// Each one keeps about 3 MiB in every engine (measured in goja).
const SETUPS_KEPT = 4;

/** `kept`'s setup for `key`, built if it has none; only the newest few stay. */
const keptSetup = (kept: Map<string, ServerSetup>, key: string, build: () => ServerSetup): ServerSetup => {
  const setup = kept.get(key) ?? build();
  const oldest = kept.keys().next();

  // Set again, so the last one used is the newest.
  kept.delete(key);
  kept.set(key, setup);
  if (kept.size > SETUPS_KEPT && oldest.done !== true) {
    kept.delete(oldest.value);
  }

  return setup;
};

const serverSetups = new Map<string, ServerSetup>();

/**
 * Kept across calls: building the contract is 97% of a small batch (measured in goja). The key
 * is everything buildServerSetup reads; a field it reads without a place here gets a stale contract.
 */
const serverSetup = (input: Record<string, unknown>): ServerSetup => {
  // An object, not a list: a list would write a missing field and a null one the same.
  const key = JSON.stringify({
    customTools: input.customTools, overrides: input.overrides, services: input.services, restores: input.restores === true, where: contractWhere(input),
  });

  return keptSetup(serverSetups, key, () => buildServerSetup(input));
};

/**
 * An MCP handle's call: the contract blok-mcp serves for its start options (`mcp`, as mcpSurface
 * takes them) and the handle's mode, so the contract revision and the commands match Node's.
 */
const buildMcpSetup = (options: Record<string, unknown>): ServerSetup => {
  const built = mcpContractFor(contractFlagsOf(options), options.mode === 'live' ? 'live' : 'stored');

  return {
    contract: built.contract,
    tools: built.runtimes,
    ports: createHeadlessPorts({
      sanitizeFor: type => built.runtimes.get(type)?.sanitize,
      richTextFieldsFor: built.richTextFieldsFor,
      media: mediaOriginsPort(options.mediaOrigins),
    }),
    richTextFieldsFor: built.richTextFieldsFor,
    // buildMcpContracts lets a sync URL's history restore.
    restores: options.sync === true,
  };
};

const mcpSetups = new Map<string, ServerSetup>();
// One call asks for its setup several times.
const mcpSetupOf = new WeakMap<Record<string, unknown>, ServerSetup>();

/** Kept across calls, as serverSetup: the key is every option buildMcpSetup reads. */
const mcpSetup = (options: Record<string, unknown>): ServerSetup => {
  const known = mcpSetupOf.get(options);

  if (known !== undefined) {
    return known;
  }
  const { manifest, overrides, pageTitles, richTextFields, sync, source, uploads, comments, mediaOrigins } = options;
  const key = JSON.stringify({
    manifest, overrides, pageTitles, richTextFields, sync, source, uploads, comments, mediaOrigins, live: options.mode === 'live',
  });
  const setup = keptSetup(mcpSetups, key, () => buildMcpSetup(options));

  mcpSetupOf.set(options, setup);

  return setup;
};

/** A host revision: `now` until this call changes the document, then `afterWrite`. */
const hostRevisionOf = (value: unknown): { now: string; afterWrite: string } | undefined =>
  isRecord(value) && typeof value.now === 'string' && typeof value.afterWrite === 'string'
    ? { now: value.now, afterWrite: value.afterWrite }
    : undefined;

/** The answer to a call that named a document this engine does not hold: the host sends the call again with it. */
const DOCUMENT_NOT_KEPT = JSON.stringify({ documentNotKept: true });

/** Characters of the ids that loading gave to blocks without one of their own. */
const newIdsSize = (sent: OutputData, loaded: OutputData): number => loaded.blocks.reduce((sum, { id = '' }, index) =>
  id === sent.blocks[index].id ? sum : sum + `"id":"${id}",`.length, 0);

/** Characters of the links that a snapshot adds, where only the parent or only the child named the other. */
const newLinksSize = (loaded: OutputData, made: DocSnapshot): number => loaded.blocks.reduce((sum, { id = '', parent, content }) => {
  const block = made.get(id);

  if (block === undefined || (block.content.length <= (content?.length ?? 0) && (block.parent === null || parent !== undefined))) {
    return sum;
  }

  return sum + JSON.stringify({ parent: block.parent, content: block.content }).length;
}, 0);

/**
 * The document a call works on and its undo steps. A host that calls again and again on one document
 * names each state it is in (`documentKey`): the engine keeps that state, and the next call sends
 * only the name. Undefined: this engine does not hold it.
 */
const documentStateOf = (input: Record<string, unknown>, callSize: number, wrong: string): DocumentState | undefined => {
  const { documentKey: key, documentFrom: from, documentChange: change, document } = input;

  if (typeof key === 'string' && document === undefined) {
    const made = (name: string): DocumentState | undefined => isRecord(change) ? withChange(name, key, input, change) : withOtherStep(name, key);

    return keptDocument(key) ?? (typeof from === 'string' ? made(from) : undefined);
  }
  if (!isStoredDocument(document)) {
    throw new TypeError(wrong);
  }
  const { richTextFieldsFor } = isRecord(input.mcp) ? mcpSetup(input.mcp) : serverSetup(input);
  const grown = { size: 0 };
  const load = (raw: OutputData): OutputData => {
    const loaded = loadStoredDocument(raw, richTextFieldsFor, (html) => {
      const text = htmlToSegmentsNode(html);

      grown.size += Math.max(0, JSON.stringify(text).length - html.length);

      return text;
    });

    grown.size += newIdsSize(raw, loaded);

    return loaded;
  };
  const read = (loaded: OutputData): DocSnapshot => {
    const made = DocSnapshot.fromOutput(loaded);

    grown.size += newLinksSize(loaded, made);

    return made;
  };
  const snapshot = read(load(document));
  const history = carriedHistory(input.history, snapshot, load, isStoredDocument);
  const step = (entry: OutputData | 'other'): DocSnapshot | 'other' => entry === 'other' ? entry : read(entry);
  const state: DocumentState = {
    document: snapshot,
    past: (history?.past ?? []).map(step),
    future: (history?.future ?? []).map(step),
    lost: history?.lost === true,
    hostHasText: false,
    linksAsSent: isRoomCall(input) && snapshot.hasLinksOf(document.blocks),
  };

  return typeof key === 'string' ? keepLoaded(key, state, callSize + grown.size) : state;
};

const isIds = (value: unknown): value is string[] => isArray(value) && value.every(id => typeof id === 'string');

/**
 * The document after a change of the room: one live undo or redo, or another person's edits. The host sends only what
 * is different: the blocks, the root's order if it changed and the page's own fields. `exact`: loading the whole document would give the same.
 */
const changedDocument = (state: DocumentState, input: Record<string, unknown>, replay: Record<string, unknown>): { document: DocSnapshot; exact: boolean } | undefined => {
  const { removed, root, page } = replay;
  const changed: unknown = { ...(isRecord(page) && page), blocks: replay.changed };

  if (!isStoredDocument(changed) || !isIds(removed) || (root !== undefined && !isIds(root))) {
    return undefined;
  }
  const { richTextFieldsFor } = isRecord(input.mcp) ? mcpSetup(input.mcp) : serverSetup(input);
  const sent = new Map(changed.blocks.map(block => [block.id, block]));
  // Without their neighbors the blocks cannot be linked, so they load without links and get the host's after it.
  const alone = changed.blocks.map(({ parent: _parent, content: _content, ...block }) => block);
  const loaded = DocSnapshot.fromOutput(loadStoredDocument({ ...changed, blocks: alone }, richTextFieldsFor));
  const linked = loaded.ids().flatMap((id) => {
    const block = loaded.get(id);
    const { parent = null, content = [] } = sent.get(id) ?? {};

    return block === undefined ? [] : [{ ...block, parent, content: [...content] }];
  });
  const { document: target, fits } = state.document.rewritten(linked, removed, root, loaded);
  const asSent = linked.length === changed.blocks.length && linked.every(({ id, type, data, tunes }) =>
    deepEqual({ type, data, tunes }, { type: sent.get(id)?.type, data: sent.get(id)?.data, tunes: sent.get(id)?.tunes }));

  return { document: target, exact: state.linksAsSent && fits && asSent };
};

/** The state `from` after other people's edits, kept as `key`. Undefined when the host must send the whole document. */
const withChange = (from: string, key: string, input: Record<string, unknown>, change: Record<string, unknown>): DocumentState | undefined => {
  const before = keptDocument(from);

  if (before === undefined) {
    return undefined;
  }
  const made = changedDocument(before, input, change);

  if (made?.exact !== true) {
    return undefined;
  }

  return keepChanged(key, {
    document: made.document, past: [], future: [], lost: false, hostHasText: false, linksAsSent: true, madeFrom: from,
  }, before);
};

/** Keeps what the room's replay leaves under the key of the next call. False when the call names no keys. */
const keepReplayed = (input: Record<string, unknown>, held: DocumentState, document: DocSnapshot): boolean => {
  const { documentKey: madeFrom, nextDocumentKey: nextKey } = input;

  if (typeof nextKey !== 'string' || typeof madeFrom !== 'string') {
    return false;
  }
  keepAfter(nextKey, { ...held, document, hostHasText: false, madeFrom }, held.document);

  return true;
};

/** The state with that document as its one step to undo or redo, for the approval. */
const withReplay = (state: DocumentState, target: DocSnapshot, batch: unknown): DocumentState => {
  const [first]: unknown[] = isRecord(batch) && isArray(batch.commands) ? batch.commands : [];
  const undo = isRecord(first) && first.name === 'history.undo';

  return { ...state, lost: false, past: undo ? [target] : [], future: undo ? [] : [target] };
};

/** `{ ...session.history(), revision }` as JSON, from the texts the blocks keep. */
const historyText = (session: ReturnType<typeof createDocumentAgentSession>): string => {
  const { past, future, lost } = session.snapshots();
  const list = (steps: typeof past): string => `[${steps.map(step => step === 'other' ? '"other"' : step.outputText()).join(',')}]`;

  return `{"past":${list(past)},"future":${list(future)}${lost === true ? ',"lost":true' : ''},"revision":${JSON.stringify(session.contentRevision())}}`;
};

/** What a batch left of the document and of its steps, as JSON members. */
interface LeftOver { document: string; history?: string }

const UNCHANGED: LeftOver = { document: '"unchanged":true' };

/** A call on a live room, from an MCP server or from a host's own executor. */
const isRoomCall = (input: Record<string, unknown>): boolean => (isRecord(input.mcp)
  ? input.mcp.mode === 'live'
  : input.runtime === 'csharp-live');

/**
 * A host that names no states gets the whole document and its steps. A host that does gets them once,
 * since loading can repair what it sent; after that it gets only what changed, and its steps by name.
 */
const leftOver = (
  input: Record<string, unknown>, state: DocumentState, session: ReturnType<typeof createDocumentAgentSession>
): LeftOver => {
  const { documentKey: key, nextDocumentKey: nextKey } = input;
  const { document, past, future, lost } = session.snapshots();
  // Only a session host asks for its steps back; a plain call keeps none.
  const whole = (): LeftOver => ({
    document: `"document":${document.outputText()}`, ...('history' in input && { history: `"history":${historyText(session)}` }),
  });

  if (typeof key !== 'string' || typeof nextKey !== 'string') {
    return whole();
  }
  const after: DocumentState = {
    document, past, future, lost: lost === true, hostHasText: true, linksAsSent: true, madeFrom: key,
  };

  // A room holds the steps itself, and compares the document with its own.
  if (isRoomCall(input)) {
    if (document === state.document) {
      return UNCHANGED;
    }
    keepAfter(nextKey, { ...after, past: [], future: [], lost: false, hostHasText: false }, state.document);

    return whole();
  }
  if (state.hostHasText && isSameState(state, after)) {
    return UNCHANGED;
  }
  keepDocument(nextKey, after);

  return {
    document: `"document":${document.outputText()}`,
    history: state.hostHasText
      ? `"historySteps":${JSON.stringify({ ...nameSteps(state, after), revision: session.contentRevision() })}`
      : `"history":${historyText(session)}`,
  };
};

/**
 * Reads a document before the first call on it, and writes its texts once, so that call finds both.
 * A document that loads as it was sent needs no copy in the first write's answer.
 */
const agentKeepDocumentResult = (inputJson: string): string => {
  const input = parseRecord(inputJson);
  const state = documentStateOf(input, inputJson.length, 'agentKeepDocument input requires a `document` with a valid `blocks` array.');

  if (state === undefined) {
    return DOCUMENT_NOT_KEPT;
  }
  const isLive = isRecord(input.mcp) && input.mcp.mode === 'live';

  // A live room counts its revisions itself.
  if (!isLive) {
    revisionOf(state.document);
  }
  state.document.nesting();

  const written = state.document.outputText();

  // A live room compares the document with its own (see leftOver).
  state.hostHasText = !isLive && written === JSON.stringify(input.document);

  return '{}';
};

const createServerAgentSession = (
  input: Record<string, unknown>,
  state: DocumentState,
  actor: AgentActor,
  onRestore?: (version: string) => void,
  createPage?: AgentPorts['createPageDocument'],
  uploader?: Record<string, unknown>,
  openPage?: OpenPage
): ReturnType<typeof createDocumentAgentSession> => {
  const setup = isRecord(input.mcp) ? mcpSetup(input.mcp) : serverSetup(input);
  // The ticket of a read-only live handle cannot reach the preview route, so the host never asks it.
  const readOnlyLive = isRecord(input.mcp) && input.mcp.mode === 'live' && input.mcp.write !== true;
  const versionHistory = loadedVersionHistory(input.versionHistory, setup.restores ? onRestore : undefined, readOnlyLive);
  const hostRevision = hostRevisionOf(input.revision);

  return createDocumentAgentSession({
    document: state.document,
    tools: setup.tools, contract: setup.contract, actor, runtime: 'jint',
    ports: {
      ...setup.ports,
      ...(createPage !== undefined && { createPageDocument: createPage }),
      ...(openPage !== undefined && { openPageDocument: openPage }),
    },
    ...((createPage !== undefined || openPage !== undefined) && { pageTitles: 'page-map' as const }),
    ...((versionHistory !== undefined || uploader !== undefined) && { services: {
      ...(versionHistory !== undefined && { versionHistory }),
      ...(uploader !== undefined && { uploader }),
    } }),
    history: historyOf(state),
    ...(hostRevision !== undefined && { hostRevision }),
  });
};

/**
 * MCP elicitation, from the replies the client sent with this request. Jint cannot wait on the
 * host, so a first round records the question and refuses; the host asks and the client retries.
 */
const approvalOf = (value: unknown): { approve?: AgentApprover; asked: AgentApprovalRequest[]; clientName: string } | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const asked: AgentApprovalRequest[] = [];

  return {
    asked,
    clientName: typeof value.clientName === 'string' ? value.clientName : '',
    ...(canElicit(value.capabilities) && { approve: elicitationApprover(bareReplies(value.replies), asked, readInputResponse) }),
  };
};

/**
 * The replies blok-mcp's handler sees: the SDK keeps only bare result objects and drops any other
 * entry, and a wrapped `{ method, result }` one, before the handler runs (partitionInputResponses).
 */
const bareReplies = (replies: unknown): Record<string, unknown> | undefined => (isRecord(replies)
  ? Object.fromEntries(Object.entries(replies).filter(([, entry]) => isRecord(entry) && !('method' in entry) && !('result' in entry)))
  : undefined);

const readOnlyRefusal = (mode: unknown): AgentResult => ({
  ok: false,
  error: surfaceError('READ_ONLY', mode === 'live' ? 'This handle cannot write to the room.' : 'This handle is read-only. Open the document with write: true.').agentError,
  warnings: [],
});

const documentTextOf = (form: unknown, document: OutputData): string | undefined => {
  if (form === 'file') {
    return savedFileText(document);
  }

  return form === 'compact' ? JSON.stringify(document) : undefined;
};

const agentExecuteResult = async (inputJson: string): Promise<string> => {
  const input = parseRecord(inputJson);
  const { actor, batch } = input;

  if (!isAgentActor(actor)) {
    throw new TypeError('agentExecute input requires an `actor` with string `id`, string `name` and kind `agent`.');
  }
  // An MCP call's batch is unchecked wire input, as in Node: core's checkEnvelope refuses a malformed one.
  if (!isRecord(input.mcp) && !isBatchEnvelope(batch)) {
    throw new TypeError('agentExecute input requires a `batch` with a `commands` array of command objects.');
  }

  const restoring: { version?: string } = {};
  const pages = createsPages(input) ? createdPagesPort(input) : undefined;
  const uploads = isRecord(input.uploads) ? replayUploader(input.uploads) : undefined;
  const held = documentStateOf(input, inputJson.length, 'agentExecute input requires a `document` with a valid `blocks` array.');

  if (held === undefined) {
    return DOCUMENT_NOT_KEPT;
  }
  const replay = isRecord(input.replay) && isIds(input.replay.root) ? changedDocument(held, input, input.replay) : undefined;

  if (isRecord(input.replay) && replay === undefined) {
    throw new TypeError('agentExecute `replay` requires a `changed` array of blocks, and `removed` and `root` arrays of ids.');
  }
  const state = replay === undefined ? held : withReplay(held, replay.document, batch);
  const session = createServerAgentSession(input, state, actor, (version) => {
    restoring.version = version;
  }, pages?.port, uploads?.service, writesPages(input) ? pageWritesPort(input) : undefined);
  const mcp = isRecord(input.mcp) ? input.mcp : undefined;
  const approval = approvalOf(input.approval);
  // A host that names its states keeps the one it has, steps and all.
  const untouched = typeof input.documentKey === 'string' ? { unchanged: true } : { document: input.document };

  try {
    state.document.readOrder();
    // Not by the hash of the content: a live room needs none, and its call would write the whole document for it.
    const isChanged = (): boolean => !session.snapshots().document.hasContentOf(state.document);
    // MCP only: a write on a read-only handle never runs (src/mcp stored and live sessions).
    const writes = mcp === undefined ? undefined : mcpWrites(mcp, batch);

    if (mcp !== undefined && writes === true && mcp.write !== true) {
      return JSON.stringify({ result: readOnlyRefusal(mcp.mode), ...untouched, edits: [], writes, save: false });
    }
    // Unchecked on purpose, as Node's dispatcher passes it: core refuses a malformed batch.
    const ran = await session.execute(batch as AgentBatch, approval?.approve === undefined ? {} : { approve: approval.approve });
    const question = approval?.asked[0];

    // The batch applied nothing; the host asks the person, and the client sends the call again with the reply.
    if (question !== undefined) {
      return JSON.stringify({ ask: { key: approvalKey(question), ...approvalQuestion(question, approval?.clientName ?? '') } });
    }
    const hostUpload = uploads?.next();

    // Stopped in a prepare step, before anything was written: the host runs the call and sends the batch again.
    if (hostUpload !== undefined) {
      return JSON.stringify({ upload: hostUpload });
    }
    const unused = withUnusedPages(ran, pages?.unused ?? []);
    // MCP only, as src/mcp/stored-session.ts: a file this deep is one no port could open again.
    const tooDeep = mcp !== undefined && writes === true && unused.ok && isChanged()
      ? tooDeepToSave(session.nesting())
      : null;
    const result: AgentResult = tooDeep === null ? unused : { ok: false, error: tooDeep.agentError, warnings: unused.warnings };

    // A batch failed for an unused page, or refused as too deep, wrote nothing C# keeps: answer as if it never ran.
    if (ran.ok && !result.ok) {
      return JSON.stringify({
        result, ...untouched, edits: [], ...('history' in input && { history: input.history }),
        ...(writes !== undefined && { writes, save: false }),
      });
    }
    // The room replays the step itself, and then finds the document it leaves under the next key.
    if (replay !== undefined) {
      const kept = result.ok && replay.exact && keepReplayed(input, held, replay.document);

      return JSON.stringify({ result, unchanged: true, edits: [], writes, ...(kept && { kept }) });
    }
    // As src/mcp/stored-session.ts: a failed, reading or unchanged batch saves nothing.
    const save = writes === true && result.ok && isChanged();
    const text = save && input.documentText !== undefined ? documentTextOf(input.documentText, session.output()) : undefined;

    const left = leftOver(input, state, session);
    const rest = JSON.stringify({
      ...(result.ok && restoring.version !== undefined && { restore: restoring.version }),
      ...(writes !== undefined && { writes, save }),
      ...(text !== undefined && { documentText: text }),
    }).slice(1, -1);
    const members = [`"result":${JSON.stringify(result)}`, left.document, `"edits":${JSON.stringify(session.lastEdits())}`, left.history, rest];

    return `{${members.filter(member => member !== undefined && member !== '').join(',')}}`;
  } finally {
    session.close();
  }
};

/** Whether the batch holds a writing command of the handle's contract (src/mcp isWriteBatch). */
const mcpWrites = (mcp: Record<string, unknown>, batch: unknown): boolean => {
  const contract = mcpSetup(mcp).contract;

  return isWriteBatch(batch, new Map(contract.commands.map(entry => [entry.name, entry.readOnly])));
};

/**
 * blok_read and blok_describe on an MCP handle's document: `{ answer }` as blok-mcp shapes it.
 * A model-fixable refusal is an error answer; anything else throws, as it does in Node.
 */
const mcpSessionAnswer = async (inputJson: string, tool: 'blok_read' | 'blok_describe'): Promise<string> => {
  const input = parseRecord(inputJson);
  const { actor } = input;
  const wrong = `${tool} input requires \`mcp\`, a \`document\` with a valid \`blocks\` array and an agent \`actor\`.`;

  if (!isAgentActor(actor) || !isRecord(input.mcp)) {
    throw new TypeError(wrong);
  }
  const state = documentStateOf(input, inputJson.length, wrong);

  if (state === undefined) {
    return DOCUMENT_NOT_KEPT;
  }
  const session = createServerAgentSession(input, state, actor);

  try {
    const structuredContent = tool === 'blok_read'
      ? { ...await session.read(isRecord(input.view) ? input.view : {}) }
      : { ...session.describe(isRecord(input.query) ? input.query : {}) };

    return JSON.stringify({ answer: { structuredContent, isError: false } });
  } catch (thrown) {
    const error = modelFixable(thrown);

    if (error === null) {
      throw thrown;
    }

    return JSON.stringify({ answer: errorOutcome(tool, error) });
  } finally {
    session.close();
  }
};

/**
 * How many pages the batch creates, found by running it on a copy with placeholder ids.
 * A refused batch answers its result instead, so the host creates nothing for it.
 */
const agentPagesNeededResult = async (inputJson: string): Promise<string> => {
  const input = parseRecord(inputJson);
  const { actor, batch } = input;

  if (!isAgentActor(actor)) {
    throw new TypeError('agentPagesNeeded input requires an `actor` with string `id`, string `name` and kind `agent`.');
  }
  if (!isBatchEnvelope(batch)) {
    throw new TypeError('agentPagesNeeded input requires a `batch` with a `commands` array of command objects.');
  }
  const counted = { count: 0 };
  const writes: { pageId: string; batch: unknown }[] = [];
  const state = documentStateOf(input, inputJson.length, 'agentPagesNeeded input requires a `document` with a valid `blocks` array.');

  if (state === undefined) {
    return DOCUMENT_NOT_KEPT;
  }
  const session = createServerAgentSession(input, state, actor, undefined, () => {
    counted.count += 1;

    return Promise.resolve({ pageId: `planned-page-${counted.count}` });
  }, undefined, writesPages(input) ? recordedWritesPort(writes) : undefined);

  // The same approver as agentExecute: a retry that carries the yes counts its pages.
  const approve = approvalOf(input.approval)?.approve;

  try {
    const result = await session.execute(batch, approve === undefined ? {} : { approve });

    // A refused batch may have prepared pages first, as Node makes them mid-batch: `prepared` says how many.
    // page.rename is the only command in its batch, so a write is never mixed with page inserts.
    if (result.ok && writes.length > 0) {
      return JSON.stringify({ count: 0, writes });
    }

    return JSON.stringify(result.ok ? { count: counted.count } : { count: 0, result, ...(counted.count > 0 && { prepared: counted.count }) });
  } finally {
    session.close();
  }
};

const agentPlanHostResult = async (inputJson: string): Promise<string> => {
  const input = parseRecord(inputJson);
  const { actor, batch } = input;

  if (!isAgentActor(actor)) {
    throw new TypeError('agentPlanHost input requires an `actor` with string `id`, string `name` and kind `agent`.');
  }
  const state = documentStateOf(input, inputJson.length, 'agentPlanHost input requires a `document` with a valid `blocks` array.');

  if (state === undefined) {
    return DOCUMENT_NOT_KEPT;
  }
  const session = createServerAgentSession(input, state, actor);

  try {
    const planned = await session.planHost(batch);

    if (!('plan' in planned)) {
      return JSON.stringify(planned);
    }

    return JSON.stringify({
      result: planned.result,
      plan: { ...planned.plan, touched: [...planned.plan.touched] },
      batch: planned.batch,
      view: planned.view,
    });
  } finally {
    session.close();
  }
};

const run = async (operation: string, inputJson: string): Promise<string> => {
  switch (operation) {
    case 'markdownToBlocks':
      return JSON.stringify(await markdownToBlocksWithReport(parseMarkdown(inputJson)));
    /**
     * The inverse of `blocksToHtml`, and the twin of `markdownToBlocks` — same
     * envelope, same warning vocabulary. A caller importing HTML has to be told
     * what did not survive, so the report rides along.
     */
    case 'htmlToBlocks':
      return JSON.stringify(htmlToBlocksWithReport(parseHtml(inputJson)));
    case 'blocksToHtml': {
      const { document, title } = parseExportRequest(inputJson);

      return blocksToHtml(document, { title });
    }
    /**
     * Returns JSON rather than a bare string: a consumer handing Markdown to
     * something that cannot ask a follow-up question needs to know which
     * constructs degraded on the way out.
     */
    case 'blocksToMarkdown': {
      const { document, skipped, title } = parseExportRequest(inputJson);
      const report = blocksToMarkdownWithReport(document, { title });

      if (skipped > 0) {
        report.warnings.push(skippedBlockWarning(skipped));
      }

      return JSON.stringify(report);
    }
    case 'blocksToHtmlWithPages': {
      const { document, pageInfo, pageHref, title } = parsePagesRequest(inputJson);

      return blocksToHtml(document, { pageInfo, pageHref, title });
    }
    case 'blocksToMarkdownWithPages': {
      const { document, skipped, pageInfo, pageHref, title } = parsePagesRequest(inputJson);
      const report = blocksToMarkdownWithReport(document, { pageInfo, pageHref, title });

      if (skipped > 0) {
        report.warnings.push(skippedBlockWarning(skipped));
      }

      return JSON.stringify(report);
    }
    case 'blocksToPlainText': {
      const { document, options } = parsePlainTextRequest(inputJson);

      return blocksToPlainText(document, options);
    }
    /**
     * The same text, plus what the reader could make nothing of — so a caller
     * can tell a document that holds no text from one whose every block is a
     * tool this reader has never heard of. Both read as ''.
     */
    case 'blocksToPlainTextWithReport': {
      const { document, skipped, options } = parsePlainTextRequest(inputJson);
      const report = blocksToPlainTextWithReport(document, options);

      if (skipped > 0) {
        report.warnings.push(skippedBlockWarning(skipped));
      }

      return JSON.stringify(report);
    }
    /**
     * The cheap yes/no question: is this a document, does it hold anything, and
     * did the reader understand it? One walk, and nothing is serialized beyond
     * the text the emptiness test needs.
     */
    case 'inspect': {
      const { document, skipped, options } = parsePlainTextRequest(inputJson);
      const { text, warnings } = blocksToPlainTextWithReport(document, options);

      return JSON.stringify({
        blockCount: document.blocks.length,
        malformedBlockCount: skipped,
        isEmpty: text === '',
        unrecognizedBlockTypes: [...new Set(warnings.map((warning) => warning.construct))],
      });
    }
    /**
     * The version the editor stamps into a saved document. A consumer writing
     * documents outside the browser reads it from here so both sides agree on
     * what a stored document says it is.
     */
    case 'version':
      return getBlokVersion();
    /**
     * The saved format described as JSON Schema, for a caller that has to
     * constrain something else — a model's structured output, an import — to
     * what Blok actually stores.
     */
    case 'schema':
      return JSON.stringify(blokDocumentSchema);
    case 'manifest': {
      const input = parseRecord(inputJson);
      const customTools = input.customTools === undefined ? undefined : readCustomToolsFile(input.customTools);
      const services = Array.isArray(input.services)
        ? input.services.filter((service: unknown): service is HostService =>
          service === 'uploader' || service === 'linkMetadata' || service === 'pageBackend' || service === 'host'
      || service === 'versionHistory')
        : [];
      const overrides: ManifestOverrides = Object.fromEntries(
        Object.entries(isRecord(input.overrides) ? input.overrides : {})
          .filter((entry): entry is [string, ManifestOverrides[string]] => {
            const override = entry[1];

            return isRecord(override)
              && (override.hidden === undefined || typeof override.hidden === 'boolean')
              && (override.guidance === undefined || typeof override.guidance === 'string')
              && (override.hiddenActions === undefined || (Array.isArray(override.hiddenActions)
                && override.hiddenActions.every((action: unknown) => typeof action === 'string')));
          })
      );
      const snapshot = snapshotWithCustomTools(
        buildBuiltInSnapshot({ blokVersion: getBlokVersion(), services }),
        customTools
      );
      const manifest = buildToolManifest(snapshot, overrides);

      return JSON.stringify({ manifest, contract: buildAgentContract(manifest, COMMANDS, {
        ...contractWhere(input), services, ...(input.restores === true && { restores: true }),
      }) });
    }
    case 'extractTexts': {
      const { document, options } = parseTextsRequest(inputJson);

      return JSON.stringify(extractTexts(document, options));
    }
    case 'injectTexts':
      return injectTextsResult(inputJson);
    case 'pageIndex':
      return JSON.stringify(pageIndex(readRawDocument(parseRecord(inputJson), 'pageIndex')));
    case 'remapPageDocument':
      return remapPageDocumentResult(inputJson);
    /**
     * Legacy HTML in rich fields → segments, for the C# server, which has no
     * parser of its own that matches this one.
     */
    case 'htmlFieldsToSegments':
      return JSON.stringify(parseHtmlFields(inputJson).map(({ html, ...address }): Omit<HtmlField, 'html'> & { segments: RichText } => ({
        ...address,
        segments: htmlToSegmentsNode(html),
      })));
    case 'agentExecute':
      return agentExecuteResult(inputJson);
    case 'agentKeepDocument':
      return agentKeepDocumentResult(inputJson);
    case 'agentPlanHost':
      return agentPlanHostResult(inputJson);
    case 'agentPagesNeeded':
      return agentPagesNeededResult(inputJson);
    case 'mcpRead':
      return mcpSessionAnswer(inputJson, 'blok_read');
    case 'mcpDescribe':
      return mcpSessionAnswer(inputJson, 'blok_describe');
    default: {
      const mcp = Object.hasOwn(MCP_OPERATIONS, operation) ? MCP_OPERATIONS[operation] : undefined;

      if (mcp === undefined) {
        throw new TypeError(`Unsupported Blok runtime operation: ${operation}`);
      }

      return mcp(parseRecord(inputJson));
    }
  }
};

export const invoke = async (operation: string, inputJson: string): Promise<string> => {
  try {
    return await run(operation, inputJson);
  } finally {
    dropOldDocuments();
  }
};

/** Takes a function the host's engine set up as a global, and removes the global. */
const hostFunction = (name: string): ((...args: unknown[]) => unknown) | undefined => {
  const native: unknown = Reflect.get(globalThis, name);

  if (typeof native !== 'function') {
    return undefined;
  }
  Reflect.deleteProperty(globalThis, name);

  return (...args) => Reflect.apply(native, undefined, args) as unknown;
};

/** A host's own version of a function from text to text. It answers undefined for a text it cannot read. */
const hostTextFunction = (name: string): ((text: string) => string | undefined) | undefined => {
  const native = hostFunction(name);

  return native && ((text) => {
    const answer = native(text);

    return typeof answer === 'string' ? answer : undefined;
  });
};

const hostHash = hostTextFunction('blokHashText');
const hostManifestHash = hostTextFunction('blokHashManifest');
const hostSortKeys = hostTextFunction('blokSortKeys');
const hostDepthScan = hostFunction('blokNestsDeeperThan');
const hostNesting = hostFunction('blokNesting');

if (hostHash !== undefined) {
  useHostHash(hostHash);
}
if (hostSortKeys !== undefined) {
  useHostSortKeys(hostSortKeys);
}
if (hostNesting !== undefined) {
  useHostNesting((text) => {
    const levels = hostNesting(text);

    return typeof levels === 'number' ? levels : undefined;
  });
}
if (hostManifestHash !== undefined) {
  useHostManifestHash(hostManifestHash);
}
if (hostDepthScan !== undefined) {
  useHostDepthScan((text, limit) => hostDepthScan(text, limit) === true);
}

Reflect.set(globalThis, 'blokServerInvoke', invoke);
