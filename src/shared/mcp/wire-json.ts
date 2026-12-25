import { surfaceError, type McpSurfaceError } from './errors';

/*
 * JSON that crosses the MCP boundary: a file, an endpoint answer, a call's arguments.
 * Every host runs these through the bundle, so Node and the ports read the same values.
 */

const isHigh = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

// Older engines, and the TypeScript target, lack it.
const isWellFormed: unknown = Reflect.get(String.prototype, 'isWellFormed');

// By hand, not toWellFormed or a lookbehind regex: the ports' JS engines may lack them.
const wellFormedString = (text: string): string => {
  if (typeof isWellFormed === 'function' && Reflect.apply(isWellFormed, text, []) === true) {
    return text;
  }
  const out: { parts: string[]; from: number; at: number } = { parts: [], from: 0, at: 0 };

  while (out.at < text.length) {
    const unit = text.charCodeAt(out.at);

    if (isHigh(unit) && out.at + 1 < text.length && isLow(text.charCodeAt(out.at + 1))) {
      out.at += 2;
      continue;
    }
    if (isHigh(unit) || isLow(unit)) {
      out.parts.push(text.slice(out.from, out.at), '\uFFFD');
      out.from = out.at + 1;
    }
    out.at += 1;
  }
  if (out.parts.length === 0) {
    return text;
  }
  out.parts.push(text.slice(out.from));

  return out.parts.join('');
};

/**
 * The value with every lone UTF-16 surrogate, in strings and keys, as U+FFFD: what the ports'
 * JSON readers make of one. Recursive, so callers bound the depth first.
 */
const fixed = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return wellFormedString(value);
  }
  if (Array.isArray(value)) {
    return value.map(fixed);
  }
  if (typeof value === 'object' && value !== null) {
    const copy: Record<string, unknown> = {};

    for (const [key, item] of Object.entries(value)) {
      // Defined, not assigned: "__proto__" is a key like any other.
      Object.defineProperty(copy, wellFormedString(key), { value: fixed(item), enumerable: true, writable: true, configurable: true });
    }

    return copy;
  }

  return value;
};

/** Same shape in, same shape out: only string contents change. */
export const wellFormed = <T>(value: T): T => fixed(value) as T;

/**
 * The deepest nesting of objects and arrays Blok MCP takes, in a call's arguments, a document it
 * reads, and a document it saves. The ports' JS engines refuse JSON past 64 levels, and wrap a
 * document or arguments in up to about 4 more levels when they hand them over (agentExecute's
 * input, a history step, an answer echoing a block's data). Measured: a port failed one write
 * on a 62-level file. 48 keeps every host clear of that, with room for shapes not measured.
 */
export const MAX_JSON_DEPTH = 48;

/** Whether a parsed value nests deeper than `limit`. Stops at the first level past it, so the stack stays small. */
export const nestsDeeperThan = (value: unknown, limit: number): boolean => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (limit === 0) {
    return true;
  }

  return Object.values(value).some(item => nestsDeeperThan(item, limit - 1));
};

const [SPACE, QUOTE, OPEN_BRACE, CLOSE_BRACE, OPEN_BRACKET, CLOSE_BRACKET] = Array.from(' "{}[]', char => char.charCodeAt(0));

/** Where the JSON string that starts at `from` ends: past its closing quote, or the text's end. */
const stringEnd = (text: string, from: number): number => {
  const scan = { quote: text.indexOf('"', from), slash: 0 };

  while (scan.quote !== -1) {
    scan.slash = scan.quote;
    while (scan.slash > from && text[scan.slash - 1] === '\\') {
      scan.slash -= 1;
    }
    // After an odd number of backslashes the quote is text.
    if ((scan.quote - scan.slash) % 2 === 0) {
      return scan.quote + 1;
    }
    scan.quote = text.indexOf('"', scan.quote + 1);
  }

  return text.length;
};

type DepthScan = (text: string, limit: number) => boolean;

const host: { scan?: DepthScan } = {};

/** Gives a host's own `textNestsDeeperThan`: the scan below is slow in the servers' engines. */
export const useHostDepthScan = (scan: DepthScan): void => {
  host.scan = scan;
};

const scanDepth = (text: string, limit: number): boolean => {
  /* eslint-disable no-restricted-syntax -- runs per character of a whole file in the ports' engines.
     Not a global regex: goja starts each search of non-ASCII text at its first character. */
  let depth = 0;
  let at = 0;

  while (at < text.length) {
    const unit = text.charCodeAt(at);

    at += 1;
    // A saved file is mostly indentation.
    if (unit === SPACE) {
      continue;
    }
    if (unit === QUOTE) {
      at = stringEnd(text, at);
    } else if (unit === OPEN_BRACE || unit === OPEN_BRACKET) {
      depth += 1;
    } else if (unit === CLOSE_BRACE || unit === CLOSE_BRACKET) {
      depth -= 1;
    }
    if (depth > limit) {
      return true;
    }
  }
  /* eslint-enable no-restricted-syntax */

  return false;
};

/** Whether JSON text nests deeper than `limit`. Brackets inside strings do not count. Valid JSON is not checked here. */
export const textNestsDeeperThan = (text: string, limit: number): boolean => host.scan?.(text, limit) ?? scanDepth(text, limit);

/** The refusal for a batch whose document would nest past MAX_JSON_DEPTH; null when it fits. Checked before any save. */
export const tooDeepToSave = (levels: number): McpSurfaceError | null => levels > MAX_JSON_DEPTH
  ? surfaceError('INVALID_ARGS', `This batch would nest the document deeper than ${MAX_JSON_DEPTH} levels of objects and arrays, so nothing was saved. Send flatter data.`)
  : null;
