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

/** `url` strings at any depth: a variant list, a file cell. */
const nestedUrls = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap(nestedUrls);
  }
  if (!isRecord(value)) {
    return [];
  }

  return Object.entries(value).flatMap(([key, inner]) => key === 'url' && typeof inner === 'string' ? [inner] : nestedUrls(inner));
};

/** HTML anywhere in the data: inline embed segments, and HTML-carrying strings such as table cells. */
const htmlUrls = (value: unknown, media: MediaPort): string[] => {
  if (typeof value === 'string') {
    return value.includes('<') ? media.urlsInHtml(value) : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap(inner => htmlUrls(inner, media));
  }

  return isRecord(value) ? Object.values(value).flatMap(inner => htmlUrls(inner, media)) : [];
};

/** Data an edit writes, one entry per block. Only the edit's own values: a setData patch, not the whole block. */
interface Written {
  fields: Readonly<Record<string, UrlField>>;
  data: Record<string, unknown>;
  blockId: string | undefined;
  html: boolean;
}

const fieldsOf = (type: string | undefined): Readonly<Record<string, UrlField>> =>
  type === undefined ? {} : URL_FIELDS[type] ?? {};

const writtenData = (edit: Edit, typeOf: (id: string) => string | undefined): Written[] => {
  const block = (type: string | undefined, data: Record<string, unknown>, blockId: string): Written =>
    ({ fields: fieldsOf(type), data, blockId, html: true });

  switch (edit.op) {
    case 'insert': {
      const walk = (planned: typeof edit.block): Written[] =>
        [block(planned.type, planned.data, planned.id), ...planned.children.flatMap(walk)];

      return walk(edit.block);
    }
    case 'replaceType':
      return [block(edit.type, edit.data, edit.id)];
    case 'setData':
      return [block(typeOf(edit.id), edit.patch, edit.id)];
    case 'setRichText':
      return [block(undefined, { [edit.field]: edit.value }, edit.id)];
    case 'setPageField':
      return [{ fields: PAGE_FIELDS, data: { [edit.key]: edit.value }, blockId: undefined, html: false }];
    case 'move':
    case 'remove':
    case 'setTunes':
      return [];
  }
};

const fieldUrls = (written: Written): Array<{ field: string; url: string } & UrlField> =>
  Object.entries(written.fields).flatMap(([name, how]) => {
    const value = written.data[name];
    const urls = typeof value === 'string' ? [value] : nestedUrls(value);

    return urls.map(url => ({ field: name, url, ...how }));
  });

const isUnsafe = (url: string, sink: Sink): boolean =>
  sink === 'img' ? hasUnsafeImageUrl(url) : hasUnsafeUrlProtocol(url, sink);

/** Every string at any depth. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return [value];
  }

  return Array.isArray(value) || isRecord(value) ? Object.values(value).flatMap(strings) : [];
};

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
 * (MCP, the store, the server runtimes) nothing is checked.
 * `typeOf` reads a block's type in the document as the batch has changed it so far.
 */
export const mediaProblems = (
  media: MediaPort | undefined,
  edit: Edit,
  commandIndex: number,
  typeOf: (id: string) => string | undefined
): AgentError[] => media === undefined ? [] : writtenData(edit, typeOf).flatMap(written => {
  const urls = [
    ...fieldUrls(written).filter(found => found.loads).map(found => found.url),
    ...written.html ? htmlUrls(written.data, media) : [],
  ];

  return [...new Set(urls)].filter(url => !media.allows(url)).map(url => refused(url, commandIndex, written.blockId));
});

/**
 * The refusals for script-capable URLs an edit writes into a URL field, on every host.
 * Inline HTML is left out: the sanitizer already cleans it.
 * A URL a convert carries over from the block's own data is not the agent's, so it stays.
 */
export const unsafeUrlProblems = (
  edit: Edit,
  commandIndex: number,
  blockOf: (id: string) => { type: string; data: Record<string, unknown> } | undefined
): AgentError[] => {
  const carried = new Set(edit.op === 'replaceType' ? strings(blockOf(edit.id)?.data) : []);

  return writtenData(edit, id => blockOf(id)?.type).flatMap(written => fieldUrls(written)
    .filter(found => isUnsafe(found.url, found.sink) && !carried.has(found.url))
    .map(({ field: name, url }) => failure('DATA_REJECTED', `${subject(written.blockId)} sets ${name} to ${url}, a script-capable URL. Blok never stores one there: use an http(s) URL.`, {
      commandIndex, path: `/commands/${commandIndex}`,
      details: { ...(written.blockId !== undefined && { blockId: written.blockId }), reason: 'unsafe-url', field: name, url },
    }).error));
};
