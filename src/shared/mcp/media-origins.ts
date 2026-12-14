/*
 * No `new URL` here: the server runtime bundle runs in goja, Jint and QuickJS, which have no URL.
 * The parse follows the WHATWG steps for http(s) far enough to find the host a browser would
 * fetch from. Hosts outside plain ASCII (IDN, percent-escapes) are not canonicalised: they never
 * match an entry, so they are refused rather than guessed.
 */

const DEFAULT_PORTS: Readonly<Record<string, string>> = { 'http:': '80', 'https:': '443' };
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const PLAIN_HOST = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/;

/** `scheme//host[:port]` for an authority, or null when a browser would not load it or Blok cannot tell. */
const originOf = (scheme: string, afterScheme: string): string | null => {
  // Special schemes skip every leading slash and backslash before the authority.
  const rest = afterScheme.replace(/^[/\\]*/, '');
  const authority = rest.slice(0, rest.search(/[/\\?#]|$/));
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
  const match = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(hostPort);

  if (match === null || match[1] === '' || !PLAIN_HOST.test(match[1])) {
    return null;
  }
  const port = match[2] === undefined || match[2] === '' ? '' : String(Number(match[2]));

  if (Number(port) > 65535) {
    return null;
  }

  return `${scheme}//${match[1]}${port === '' || port === DEFAULT_PORTS[scheme] ? '' : `:${port}`}`;
};

/**
 * Where a media URL loads from. `none`: no server, or the host page's own (data:, blob:, a
 * relative path). `invalid`: nothing Blok can check. A scheme-relative `//host` is taken as https.
 */
export const mediaServerOf = (url: string): { scheme: string; origin: string } | 'none' | 'invalid' => {
  // As the URL parser: trim C0 controls and spaces, drop tabs and newlines anywhere.
  const cleaned = url.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '').replace(/[\t\n\r]/g, '');

  if (cleaned === '') {
    return 'none';
  }
  const scheme = SCHEME.exec(cleaned);

  if (scheme === null && !/^[/\\]{2}/.test(cleaned)) {
    return 'none';
  }
  const protocol = scheme === null ? 'https:' : `${scheme[1].toLowerCase()}:`;

  if (protocol !== 'http:' && protocol !== 'https:') {
    return 'none';
  }
  const origin = originOf(protocol, scheme === null ? cleaned : cleaned.slice(scheme[0].length));

  return origin === null ? 'invalid' : { scheme: protocol, origin };
};

/**
 * One `mediaOrigins` entry in its compared form: `https://cdn.example.com` (an origin) or `https:`
 * (any host on that scheme). Null for anything else. Only http(s) URLs are ever checked, so other
 * schemes would be dead entries.
 */
export const mediaOriginOf = (entry: string): string | null => {
  const trimmed = entry.trim();

  if (/^https?:$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  // No path, query, fragment, userinfo, backslash or space.
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(trimmed)) {
    return null;
  }
  const server = mediaServerOf(trimmed);

  return typeof server === 'object' ? server.origin : null;
};
