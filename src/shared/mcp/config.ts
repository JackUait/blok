import { mediaOriginOf } from './media-origins';
import type { BlokMcpOptions } from './options';

export class McpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpConfigError';
  }
}

export interface ParsedCli {
  options: Omit<BlokMcpOptions, 'authorize' | 'manifest' | 'overrides' | 'createPage'>;
  /** What the caller loads after parsing: files, and the hooks a URL or module names. */
  files: { manifest?: string; overrides?: string; authorize?: string; createPage?: string; handleStore?: string };
}

const VALUE_FLAGS = new Set([
  '--http', '--auth', '--sync-url', '--origin', '--ticket-url', '--oauth-issuer', '--oauth-audience', '--oauth-jwks',
  '--source', '--source-list', '--page-titles', '--rich-text-fields', '--schema', '--handle-idle-ms', '--max-handles',
  '--principal', '--manifest', '--manifest-overrides', '--authorize', '--create-page', '--handle-store', '--media-origins',
]);
// --comments stays a no-op: comments are on by default.
const SWITCH_FLAGS = new Set(['--public', '--comments', '--no-comments']);

// `flag()` looks names up by exact match, so `--auth=oauth` or a typo would be silently ignored.
const checkArgs = (argv: string[]): void => {
  const at = { index: 0 };
  const seen = new Set<string>();

  while (at.index < argv.length) {
    const arg = argv[at.index];

    if (!arg.startsWith('--')) {
      throw new McpConfigError(`Unexpected argument "${arg}"`);
    }
    const equals = arg.indexOf('=');

    if (equals > 2) {
      throw new McpConfigError(`${arg.slice(0, equals)} takes its value as the next argument, not after "="`);
    }
    if (!VALUE_FLAGS.has(arg) && !SWITCH_FLAGS.has(arg)) {
      throw new McpConfigError(`Unknown flag ${arg}`);
    }
    // flag() reads the first copy only, so a second one would be silently ignored.
    if (seen.has(arg)) {
      throw new McpConfigError(`${arg} is given twice`);
    }
    seen.add(arg);
    at.index += VALUE_FLAGS.has(arg) ? 2 : 1;
  }
};

const flag = (argv: string[], name: string): string | undefined => {
  const index = argv.indexOf(name);

  if (index === -1) {
    return undefined;
  }
  const value = argv[index + 1];

  if (value === undefined || value.startsWith('--')) {
    throw new McpConfigError(`${name} needs a value`);
  }

  return value;
};

const positiveInt = (name: string, raw: string | undefined): number | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);

  if (!Number.isInteger(value) || value < 1) {
    throw new McpConfigError(`${name} must be a positive integer, got "${raw}"`);
  }

  return value;
};

const oneOf = <T extends string>(name: string, raw: string | undefined, allowed: readonly T[]): T | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const match = allowed.find((value) => value === raw);

  if (match === undefined) {
    throw new McpConfigError(`${name} must be one of ${allowed.join(', ')}, got "${raw}"`);
  }

  return match;
};

const parseSource = (
  raw: string | undefined,
  env: Record<string, string | undefined>,
  list: string | undefined
): BlokMcpOptions['source'] => {
  if (raw === undefined) {
    return undefined;
  }
  if (raw.startsWith('files:')) {
    return { kind: 'files', dir: raw.slice('files:'.length) };
  }
  if (raw.startsWith('endpoint:')) {
    return {
      kind: 'endpoint',
      url: raw.slice('endpoint:'.length),
      endpointAuth: env.BLOK_DOC_ENDPOINT_AUTH ?? '',
      ...(list !== undefined && { list }),
    };
  }

  throw new McpConfigError(`--source must be files:<dir> or endpoint:<url>, got "${raw}"`);
};

/** The files store's directory; memory (the default) needs none. */
const parseHandleStore = (raw: string | undefined): string | undefined => {
  if (raw === undefined || raw === 'memory') {
    return undefined;
  }
  if (raw.startsWith('files:') && raw.length > 'files:'.length) {
    return raw.slice('files:'.length);
  }

  throw new McpConfigError(`--handle-store must be memory or files:<dir>, got "${raw}"`);
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((field: unknown) => typeof field === 'string');

const isRichTextFields = (value: unknown): value is Record<string, string[]> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.values(value).every(isStringArray);

const parseRichTextFields = (raw: string | undefined): BlokMcpOptions['richTextFields'] => {
  if (raw === undefined) {
    return undefined;
  }
  const parsed: unknown = (() => {
    try {
      const value: unknown = JSON.parse(raw);

      return value;
    } catch {
      return undefined;
    }
  })();

  if (!isRichTextFields(parsed)) {
    throw new McpConfigError('--rich-text-fields must be JSON like {"callout":["title"]}');
  }

  return parsed;
};

const mediaOriginsOf = (name: string, entries: readonly string[]): string[] => [...new Set(entries.map((entry) => {
  const origin = mediaOriginOf(entry);

  if (origin === null) {
    throw new McpConfigError(`${name} entry "${entry}" must be an http(s) origin like https://cdn.example.com, or a scheme like https:`);
  }

  return origin;
}))];

/** A comma-separated list. Empty means unset: every media URL loads. `name` is where the value came from. */
const parseMediaOrigins = (name: string, raw: string | undefined): string[] | undefined => {
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const entries = raw.split(',').map(entry => entry.trim());

  if (entries.includes('')) {
    throw new McpConfigError(`${name} has an empty entry`);
  }

  return mediaOriginsOf(name, entries);
};

const parseAuth = (argv: string[], kind: 'none' | 'oauth'): BlokMcpOptions['auth'] => {
  if (kind === 'none') {
    return { kind: 'none' };
  }
  const issuer = flag(argv, '--oauth-issuer');
  const audience = flag(argv, '--oauth-audience');
  const jwksUrl = flag(argv, '--oauth-jwks');

  if (issuer === undefined || audience === undefined || jwksUrl === undefined) {
    throw new McpConfigError('--auth oauth needs --oauth-issuer, --oauth-audience and --oauth-jwks');
  }

  return { kind: 'oauth', issuer, audience, jwksUrl };
};

const parseTickets = (
  ticketUrl: string | undefined,
  env: Record<string, string | undefined>
): BlokMcpOptions['tickets'] => {
  if (ticketUrl !== undefined) {
    const hostToken = env.BLOK_MCP_HOST_TOKEN;

    if (hostToken === undefined || hostToken === '') {
      throw new McpConfigError('--ticket-url needs BLOK_MCP_HOST_TOKEN');
    }

    return { kind: 'url', url: ticketUrl, hostToken };
  }

  return env.BLOK_SECRET !== undefined && env.BLOK_SECRET !== ''
    ? { kind: 'secret', secret: env.BLOK_SECRET }
    : undefined;
};

export const parseMcpArgs = (
  argv: string[],
  env: Record<string, string | undefined>
): ParsedCli => {
  checkArgs(argv);
  const http = flag(argv, '--http') ?? env.BLOK_MCP_HTTP;
  const authKind = oneOf('--auth', flag(argv, '--auth'), ['none', 'oauth'] as const) ?? 'none';
  const syncUrl = flag(argv, '--sync-url') ?? env.BLOK_SYNC_URL;
  const origin = flag(argv, '--origin') ?? env.BLOK_MCP_ORIGIN;
  const ticketUrl = flag(argv, '--ticket-url') ?? env.BLOK_TICKET_URL;
  const auth = parseAuth(argv, authKind);
  const tickets = parseTickets(ticketUrl, env);
  // An empty flag counts as not given, so it never drops a policy set in the env var.
  const mediaOriginsFlag = flag(argv, '--media-origins')?.trim() || undefined;
  const mediaOrigins = mediaOriginsFlag === undefined
    ? parseMediaOrigins('BLOK_MCP_MEDIA_ORIGINS', env.BLOK_MCP_MEDIA_ORIGINS)
    : parseMediaOrigins('--media-origins', mediaOriginsFlag);

  if (http === undefined && argv.includes('--public')) {
    throw new McpConfigError('--public applies to --http only');
  }

  const options: ParsedCli['options'] = {
    transport: http === undefined
      ? { kind: 'stdio' }
      : { kind: 'http', listen: http, ...(argv.includes('--public') && { public: true }) },
    auth,
    ...(syncUrl !== undefined && { sync: { url: syncUrl, ...(origin !== undefined && { origin }) } }),
    ...(tickets !== undefined && { tickets }),
    source: parseSource(flag(argv, '--source'), env, flag(argv, '--source-list')),
    pageTitles: oneOf('--page-titles', flag(argv, '--page-titles'), ['off', 'page-map'] as const),
    richTextFields: parseRichTextFields(flag(argv, '--rich-text-fields') ?? env.BLOK_RICH_TEXT_FIELDS),
    schema: oneOf('--schema', flag(argv, '--schema'), ['envelope', 'full', 'mixed'] as const),
    handleIdleMs: positiveInt('--handle-idle-ms', flag(argv, '--handle-idle-ms')),
    maxHandlesPerPrincipal: positiveInt('--max-handles', flag(argv, '--max-handles')),
    principal: flag(argv, '--principal'),
    ...(argv.includes('--no-comments') && { comments: false }),
    ...(mediaOrigins !== undefined && { mediaOrigins }),
  };
  const manifest = flag(argv, '--manifest');
  const overrides = flag(argv, '--manifest-overrides');
  const authorize = flag(argv, '--authorize');
  const createPage = flag(argv, '--create-page');
  const handleStore = parseHandleStore(flag(argv, '--handle-store'));

  if (createPage !== undefined && !/^https?:\/\//.test(createPage)) {
    throw new McpConfigError(`--create-page must be an http(s) URL, got "${createPage}"`);
  }

  return {
    options,
    files: {
      ...(manifest !== undefined && { manifest }),
      ...(overrides !== undefined && { overrides }),
      ...(authorize !== undefined && { authorize }),
      ...(createPage !== undefined && { createPage }),
      ...(handleStore !== undefined && { handleStore }),
    },
  };
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

const hostOf = (listen: string): string => listen.startsWith('[')
  ? listen.slice(0, listen.indexOf(']') + 1)
  : listen.slice(0, listen.lastIndexOf(':'));

const UPLOAD_KINDS = new Set(['image', 'video', 'audio', 'file']);

const checkUploadLimit = (kind: string, limit: unknown): void => {
  if (!UPLOAD_KINDS.has(kind)) {
    throw new McpConfigError(`uploads.limits.${kind} is not a kind: use image, video, audio or file`);
  }
  if (typeof limit !== 'object' || limit === null || Array.isArray(limit)) {
    throw new McpConfigError(`uploads.limits.${kind} must be an object with types and maxSize`);
  }
  const types: unknown = Reflect.get(limit, 'types');
  const maxSize: unknown = Reflect.get(limit, 'maxSize');

  if (types !== undefined && !(Array.isArray(types) && types.every(type => typeof type === 'string'))) {
    throw new McpConfigError(`uploads.limits.${kind}.types must be a list of MIME types`);
  }
  if (maxSize !== undefined && !(typeof maxSize === 'number' && Number.isSafeInteger(maxSize) && maxSize > 0)) {
    throw new McpConfigError(`uploads.limits.${kind}.maxSize must be a positive whole number of bytes`);
  }
};

const checkUploads = (options: BlokMcpOptions): void => {
  const uploads = options.uploads;

  if (uploads === undefined) {
    return;
  }
  if (typeof uploads.uploader?.uploadByFile !== 'function') {
    throw new McpConfigError('uploads.uploader needs an uploadByFile function');
  }
  const limits: unknown = uploads.limits;

  if (limits !== undefined && (typeof limits !== 'object' || limits === null || Array.isArray(limits))) {
    throw new McpConfigError('uploads.limits must be an object keyed by image, video, audio or file');
  }
  for (const [kind, limit] of Object.entries(limits ?? {})) {
    checkUploadLimit(kind, limit);
  }
  // Over HTTP the caller is remote, and a path would read this machine's disk for them.
  if (uploads.root !== undefined && options.transport.kind === 'http') {
    throw new McpConfigError('uploads.root reads local files, so it works over stdio only');
  }
};

const shown = (value: unknown): string => typeof value === 'string' ? `"${value}"` : String(value);

// A library host passes these unchecked; the CLI flags check them in parseMcpArgs.
const checkValues = (options: BlokMcpOptions): void => {
  const allowed: Array<[keyof BlokMcpOptions, readonly string[]]> = [
    ['schema', ['envelope', 'full', 'mixed']],
    ['pageTitles', ['off', 'page-map']],
  ];

  for (const [name, values] of allowed) {
    const value: unknown = options[name];

    if (value !== undefined && !values.some(item => item === value)) {
      throw new McpConfigError(`${name} must be one of ${values.join(', ')}, got ${shown(value)}`);
    }
  }
  for (const name of ['handleIdleMs', 'maxHandlesPerPrincipal'] as const) {
    const value: unknown = options[name];

    // Number.isInteger, as the CLI flags: --handle-idle-ms 9007199254740993 is accepted.
    if (value !== undefined && !(typeof value === 'number' && Number.isInteger(value) && value > 0)) {
      throw new McpConfigError(`${name} must be a positive integer, got ${shown(value)}`);
    }
  }
  const mediaOrigins: unknown = options.mediaOrigins;

  if (mediaOrigins === undefined) {
    return;
  }
  if (!Array.isArray(mediaOrigins) || !mediaOrigins.every((entry: unknown) => typeof entry === 'string')) {
    throw new McpConfigError('mediaOrigins must be a list of origins or schemes');
  }
  mediaOriginsOf('mediaOrigins', mediaOrigins);
};

// The hook replaces only the stored create, so a live room would still make Blok's own pages.
const checkCreatePage = (options: BlokMcpOptions): void => {
  if (options.createPage === undefined) {
    return;
  }
  if (options.sync !== undefined) {
    throw new McpConfigError('--create-page works in stored mode only: it cannot be used with live rooms (--sync-url)');
  }
  if (options.source === undefined) {
    throw new McpConfigError('--create-page needs a document source (--source): the agent opens each new page through it');
  }
};

const HANDLE_STORE_OPS = ['count', 'tryAdd', 'acquire', 'sweep'] as const;

// A library host passes the store unchecked; a wrong one would fail only on the first open.
const checkHandleStore = (options: BlokMcpOptions): void => {
  const store: unknown = options.handleStore;

  if (store === undefined) {
    return;
  }
  if (typeof store !== 'object' || store === null || HANDLE_STORE_OPS.some(op => typeof Reflect.get(store, op) !== 'function')) {
    throw new McpConfigError('handleStore needs count, tryAdd, acquire and sweep functions');
  }
};

export const checkOptionSafety = (options: BlokMcpOptions): void => {
  checkValues(options);
  checkHandleStore(options);
  checkUploads(options);
  checkCreatePage(options);
  if (options.tickets?.kind === 'url'
    && (options.tickets.hostToken === undefined || options.tickets.hostToken === '')) {
    throw new McpConfigError('--ticket-url needs BLOK_MCP_HOST_TOKEN');
  }
  // Spec §3.5/§3.8: a live handle needs a ticket whose user is the agent, or the room cannot name it.
  if (options.sync !== undefined && options.tickets === undefined) {
    throw new McpConfigError('--sync-url needs a ticket mode: set BLOK_SECRET, or --ticket-url with BLOK_MCP_HOST_TOKEN');
  }
  if (options.transport.kind !== 'http') {
    return;
  }
  // Spec §3.8: a signing secret with no authorize hook would mint a ticket for any HTTP caller.
  if (options.tickets?.kind === 'secret' && options.authorize === undefined) {
    throw new McpConfigError('A signing secret over HTTP needs --authorize, or use --ticket-url');
  }
  const loopback = LOOPBACK_HOSTS.has(hostOf(options.transport.listen));

  if (!loopback && options.transport.public !== true) {
    throw new McpConfigError(`Refusing to bind ${options.transport.listen}: a non-loopback address needs --public`);
  }
  if (options.transport.public === true && options.auth.kind === 'none') {
    throw new McpConfigError('--public needs --auth oauth: a public MCP endpoint without auth opens every document');
  }
  // Spec §3.8: endpointAuth and OAuth say who calls, not which documents they may open.
  // Over HTTP that per-document decision is --authorize, or the host's --ticket-url with no --source.
  const hostDecides = options.tickets?.kind === 'url' && options.source === undefined;

  if (options.authorize === undefined && !hostDecides) {
    throw new McpConfigError('HTTP needs a per-document check: pass --authorize, or serve live rooms only with --ticket-url and no --source');
  }
};
