import { segmentsToHtml } from '../rich-text/segments-to-html';
import { isRichText } from '../rich-text/guards';
import { isPlaintextRule, isRule } from '../sanitize-walk';
import type { DeepSanitizerRule } from '../sanitize-walk';
import { AgentFailure, failure } from './errors';
import { hasUnsafeImageUrl, hasUnsafeUrlProtocol } from '../url-policy';

import type { AgentError, Edit } from '../../../types/agent';
import type { AgentPorts } from './types';

type MediaPort = NonNullable<AgentPorts['media']>;

/** Where a URL ends up: a link, a loaded source, or an <img> source, where SVG data: cannot run. */
type Sink = 'href' | 'src' | 'img';

interface UrlField {
  sink: Sink;
  /** Loads as soon as the block renders, so the host's media hook checks it. A link a person must click does not. */
  loads: boolean;
}

const field = (sink: Sink, loads = true): UrlField => ({ sink, loads });

/**
 * Every URL field an agent can write into block data. The sinks follow the renderers
 * (`src/view/emitters.ts`). A file url takes `src`, not `href`: the default uploader stores
 * `blob:` file URLs. The renderer rebuilds the embed frame from `source`, so the hook skips `embed`.
 * The host's hook also reads inline HTML in every field that renders as HTML.
 */
const URL_FIELDS: Readonly<Record<string, Readonly<Record<string, UrlField>>>> = {
  image: { url: field('img'), variants: field('img') },
  video: { url: field('src'), variants: field('src') },
  audio: { url: field('src'), coverUrl: field('img') },
  file: { url: field('src') },
  bookmark: { url: field('href', false), image: field('img'), favicon: field('img') },
  embed: { source: field('href', false), embed: field('src', false) },
  // `properties` holds file cells as { url } objects.
  'database-row': { cover: field('img'), properties: field('src') },
};

const PAGE_FIELDS: Readonly<Record<string, UrlField>> = { icon: field('img'), cover: field('img') };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `url` strings at any depth: a variant list, a file cell. Loops: this runs for every cell of a written row. */
const addNestedUrls = (value: unknown, urls: string[]): void => {
  if (typeof value !== 'object' || value === null) {
    return;
  }

  const inList = Array.isArray(value);

  for (const [key, inner] of Object.entries(value)) {
    if (!inList && key === 'url' && typeof inner === 'string') {
      urls.push(inner);
    } else {
      addNestedUrls(inner, urls);
    }
  }
};

const nestedUrls = (value: unknown): string[] => {
  const urls: string[] = [];

  addNestedUrls(value, urls);

  return urls;
};

type Rule = DeepSanitizerRule | undefined;

/**
 * HTML-carrying strings such as table cells. A string whose sanitize rule is `plaintext` never
 * renders as HTML, so it is skipped. Rules pass down as the sanitizer passes them (cleanObject in
 * sanitize-walk.ts); a field with no rule of its own takes its parent's. No rule: every string is HTML.
 */
const htmlUrls = (value: unknown, rule: Rule, media: MediaPort): string[] => {
  if (typeof value === 'string') {
    const plaintext = rule !== undefined && isPlaintextRule(rule);

    return !plaintext && value.includes('<') ? media.urlsInHtml(value) : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap(inner => htmlUrls(inner, rule, media));
  }
  if (!isRecord(value)) {
    return [];
  }

  return Object.entries(value).flatMap(([key, inner]) => {
    const own: unknown = isRecord(rule) && Object.hasOwn(rule, key) ? rule[key] : undefined;

    return htmlUrls(inner, own !== undefined && isRule(own as DeepSanitizerRule) ? own as DeepSanitizerRule : rule, media);
  });
};

/** A block as the document holds it. `parent` finds a row's database, whose schema says which cells hold URLs. */
interface StoredBlock {
  type: string;
  data: Record<string, unknown>;
  parent?: string | null;
  content?: readonly string[];
}

type BlockOf = (id: string) => StoredBlock | undefined;

/**
 * How the host's hook reads HTML in written data: by the block type's sanitize rules and rich-text
 * fields, as rich text (a setRichText value), or not at all (page fields).
 */
type HtmlRead = 'block' | 'rich' | false;

/** Data an edit writes, one entry per block. Only the edit's own values: a setData patch, not the whole block. */
interface Written {
  fields: Readonly<Record<string, UrlField>>;
  /** The type whose tool renders the data. Undefined when the gate cannot tell. */
  type: string | undefined;
  data: Record<string, unknown>;
  blockId: string | undefined;
  html: HtmlRead;
  /** A mermaid code block's data after the edit, when the edit changes what it draws. */
  preview?: Record<string, unknown> | undefined;
  /** Row cells of a `url` property: bare strings, so nestedUrls misses them. */
  urlCells: readonly string[];
}

const fieldsOf = (type: string | undefined): Readonly<Record<string, UrlField>> =>
  type === undefined ? {} : URL_FIELDS[type] ?? {};

const urlCellsOf = (type: string | undefined, parent: StoredBlock | undefined): string[] => {
  const schema = parent?.data.schema;

  if (type !== 'database-row' || !Array.isArray(schema)) {
    return [];
  }

  const cells: string[] = [];

  for (const property of schema) {
    if (isRecord(property) && property.type === 'url' && typeof property.id === 'string') {
      cells.push(property.id);
    }
  }

  return cells;
};

/** Whether a row under this database has cells that hold a bare URL. */
export const hasUrlCells = (type: string | undefined, parent: StoredBlock | undefined): boolean => urlCellsOf(type, parent).length > 0;

/** Rich text as the block renders it: text escaped, embeds and marks as markup. */
const richUrls = (value: unknown, media: MediaPort): string[] =>
  isRichText(value) ? media.urlsInHtml(segmentsToHtml(value)) : htmlUrls(value, undefined, media);

/** The code tool draws a mermaid block as SVG with HTML labels, so its plaintext `code` renders after all. */
const previewsAsHtml = (type: string | undefined, data: Record<string, unknown>): boolean =>
  type === 'code' && data.language === 'mermaid';

/** What the media gate needs to know about the document and its tools. */
export interface MediaLookup {
  /** The block as the batch has changed it so far. */
  block: BlockOf;
  richTextFields(type: string): readonly string[];
}

/** The URLs the HTML in written data would load. */
const writtenHtmlUrls = (written: Written, media: MediaPort, lookup: MediaLookup): string[] => {
  const { type, data } = written;

  if (written.html === false) {
    return [];
  }
  if (written.html === 'rich') {
    return Object.values(data).flatMap(value => richUrls(value, media));
  }
  const rich = type === undefined ? [] : lookup.richTextFields(type);
  const rules = type === undefined ? undefined : media.sanitizeFor?.(type);
  const html = Object.entries(data).flatMap(([name, value]) =>
    rich.includes(name) ? richUrls(value, media) : htmlUrls({ [name]: value }, rules, media));
  const code = written.preview?.code;

  return typeof code === 'string' ? [...html, ...media.urlsInHtml(code)] : html;
};

const parentOf = (block: StoredBlock | undefined, blockOf: BlockOf): StoredBlock | undefined =>
  typeof block?.parent === 'string' ? blockOf(block.parent) : undefined;

const writtenData = (edit: Edit, blockOf: BlockOf): Written[] => {
  const block = (type: string | undefined, data: Record<string, unknown>, blockId: string, parent: StoredBlock | undefined): Written => ({
    fields: fieldsOf(type), type, data, blockId, html: 'block', urlCells: urlCellsOf(type, parent),
    ...previewsAsHtml(type, data) && { preview: data },
  });

  switch (edit.op) {
    case 'insert': {
      const walk = (planned: typeof edit.block, parent: StoredBlock | undefined): Written[] =>
        [block(planned.type, planned.data, planned.id, parent), ...planned.children.flatMap(child => walk(child, planned))];

      return walk(edit.block, edit.parentId === null ? undefined : blockOf(edit.parentId));
    }
    case 'replaceType':
      return [block(edit.type, edit.data, edit.id, parentOf(blockOf(edit.id), blockOf))];
    case 'setData': {
      const stored = blockOf(edit.id);
      const merged = 'code' in edit.patch || 'language' in edit.patch ? { ...stored?.data, ...edit.patch } : undefined;
      const preview = merged !== undefined && previewsAsHtml(stored?.type, merged) ? merged : undefined;

      return [{ ...block(stored?.type, edit.patch, edit.id, parentOf(stored, blockOf)), preview }];
    }
    case 'setRichText':
      return [{ fields: {}, type: undefined, data: { [edit.field]: edit.value }, blockId: edit.id, html: 'rich', urlCells: [] }];
    case 'setPageField':
      return [{ fields: PAGE_FIELDS, type: undefined, data: { [edit.key]: edit.value }, blockId: undefined, html: false, urlCells: [] }];
    case 'move':
    case 'remove':
    case 'setTunes':
      return [];
  }
};

/** `field` is the data key, `path` names the spot for a person: a row cell is `properties.<id>`. */
type FoundUrl = { field: string; path: string; url: string } & UrlField;

const fieldUrls = (written: Written): FoundUrl[] => {
  const properties = written.data.properties;
  const cells = isRecord(properties)
    ? written.urlCells.flatMap((id): FoundUrl[] => {
      const value = properties[id];

      return typeof value === 'string' ? [{ field: 'properties', path: `properties.${id}`, url: value, ...field('href', false) }] : [];
    })
    : [];

  return [
    ...Object.entries(written.fields).flatMap(([name, how]) => {
      const value = written.data[name];
      const urls = typeof value === 'string' ? [value] : nestedUrls(value);

      return urls.map(url => ({ field: name, path: name, url, ...how }));
    }),
    ...cells,
  ];
};

const isUnsafe = (url: string, sink: Sink): boolean =>
  sink === 'img' ? hasUnsafeImageUrl(url) : hasUnsafeUrlProtocol(url, sink);

const subject = (blockId: string | undefined): string => blockId === undefined ? 'This command' : `Block "${blockId}"`;

const refused = (url: string, commandIndex: number, blockId: string | undefined): AgentError =>
  failure('DATA_REJECTED', `${subject(blockId)} would load ${url}, and this host does not let agents load media from there. Leave it out, or use a URL the host allows.`, {
    commandIndex, path: `/commands/${commandIndex}`,
    details: { ...(blockId !== undefined && { blockId }), reason: 'media-url', url },
  }).error;

/**
 * The services a tool action's prepare step gets. With a hook, the uploader checks a URL before
 * it fetches it: copying a URL is loading it, on the host's server.
 */
export const guardedServices = (
  services: Partial<Record<string, unknown>>,
  media: MediaPort | undefined,
  commandIndex: number
): Partial<Record<string, unknown>> => {
  const uploader = services.uploader;

  if (media === undefined || !isRecord(uploader) || typeof uploader.uploadByUrl !== 'function') {
    return services;
  }
  const uploadByUrl = uploader.uploadByUrl;

  return {
    ...services,
    uploader: {
      ...uploader,
      uploadByUrl: (url: unknown, ...rest: unknown[]): unknown => {
        if (typeof url === 'string' && !media.allows(url)) {
          throw new AgentFailure(refused(url, commandIndex, undefined));
        }

        return Reflect.apply(uploadByUrl, uploader, [url, ...rest]);
      },
    },
  };
};

/**
 * The refusals for media URLs an edit writes that the host's hook refuses. Without a hook
 * (the store, the server runtimes, MCP with no mediaOrigins) nothing is checked.
 * `lookup.block` reads a block in the document as the batch has changed it so far.
 */
export const mediaProblems = (
  media: MediaPort | undefined,
  edit: Edit,
  commandIndex: number,
  lookup: MediaLookup
): AgentError[] => media === undefined ? [] : writtenData(edit, lookup.block).flatMap(written => {
  const urls = [
    ...fieldUrls(written).filter(found => found.loads).map(found => found.url),
    ...writtenHtmlUrls(written, media, lookup),
  ];

  return [...new Set(urls)].filter(url => !media.allows(url)).map(url => refused(url, commandIndex, written.blockId));
});

/**
 * Whether the edit's block already held a URL, so the edit may keep it without it counting as new.
 * A data change keeps what the same field held for the same sink: a row's cells can move or copy within
 * `properties`, but a file cell's blob: URL does not vouch for a link. A convert keeps what any URL
 * field of the old type held, never other text.
 */
const heldBy = (edit: Edit, blockOf: BlockOf): ((found: FoundUrl) => boolean) => {
  const stored = edit.op === 'setData' || edit.op === 'replaceType' ? blockOf(edit.id) : undefined;
  const old = stored === undefined ? [] : fieldUrls({
    fields: fieldsOf(stored.type), type: stored.type, data: stored.data, blockId: undefined, html: false,
    urlCells: urlCellsOf(stored.type, parentOf(stored, blockOf)),
  });

  return found => old.some(each => each.url === found.url && (edit.op === 'replaceType' || (each.field === found.field && each.sink === found.sink)));
};

const typesById = (schema: unknown): Map<string, unknown> => new Map(Array.isArray(schema)
  ? schema.flatMap((property: unknown): Array<[string, unknown]> => isRecord(property) && typeof property.id === 'string' ? [[property.id, property.type]] : [])
  : []);

/**
 * A property that becomes `url` (a type change, or a deleted one restored as url) makes its rows'
 * stored values links, and no row is written. So the rows are checked here, before the schema lands.
 * A brand-new property has no cells, so it never refuses.
 */
const retypedCellProblems = (edit: Edit, commandIndex: number, blockOf: BlockOf): AgentError[] => {
  const database = edit.op === 'setData' && Object.hasOwn(edit.patch, 'schema') ? blockOf(edit.id) : undefined;

  if (edit.op !== 'setData' || database?.type !== 'database') {
    return [];
  }
  const before = typesById(database.data.schema);
  const retyped = [...typesById(edit.patch.schema)]
    .filter(([id, type]) => type === 'url' && before.get(id) !== 'url')
    .map(([id]) => id);

  if (retyped.length === 0) {
    return [];
  }

  return (database.content ?? []).flatMap((rowId) => {
    const row = blockOf(rowId);
    const properties = row?.type === 'database-row' ? row.data.properties : undefined;

    return retyped.flatMap((propertyId) => {
      const value = isRecord(properties) ? properties[propertyId] : undefined;

      return typeof value === 'string' && isUnsafe(value, 'href')
        ? [failure('DATA_REJECTED', `Changing property ${propertyId} to url would make row "${rowId}" link to ${value}, a script-capable URL. Clear that cell first, or keep the type.`, {
          commandIndex, path: `/commands/${commandIndex}`,
          details: { blockId: rowId, reason: 'unsafe-url', field: `properties.${propertyId}`, propertyId, url: value },
        }).error]
        : [];
    });
  });
};

/**
 * The refusals for script-capable URLs an edit writes into a URL field, on every host.
 * Inline HTML is left out: the sanitizer already cleans it.
 * Only new values count: a URL the block already held, or a block copied from stored ones
 * (`copied`, see PlanState.copiedIds), is not the agent's.
 */
export const unsafeUrlProblems = (
  edit: Edit,
  commandIndex: number,
  blockOf: BlockOf,
  copied: ReadonlySet<string> = new Set()
): AgentError[] => {
  // Read on the first unsafe URL: most edits write none.
  const old: { held?: ReturnType<typeof heldBy> } = {};
  const held = (found: FoundUrl): boolean => (old.held ??= heldBy(edit, blockOf))(found);

  return [...retypedCellProblems(edit, commandIndex, blockOf), ...writtenData(edit, blockOf)
    .filter(written => edit.op !== 'insert' || written.blockId === undefined || !copied.has(written.blockId))
    .flatMap(written => fieldUrls(written)
      .filter(found => isUnsafe(found.url, found.sink) && !held(found))
      .map(({ path, url }) => failure('DATA_REJECTED', `${subject(written.blockId)} sets ${path} to ${url}, a script-capable URL. Blok never stores one there: use an http(s) URL.`, {
        commandIndex, path: `/commands/${commandIndex}`,
        details: { ...(written.blockId !== undefined && { blockId: written.blockId }), reason: 'unsafe-url', field: path, url },
      }).error))];
};
