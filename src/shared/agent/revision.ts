import type { OutputData } from '../../../types/data-formats/output-data';
import { isObject } from '../type-guards';

export const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (isObject(value)) {
    const keys = Object.keys(value).sort().filter(key => value[key] !== undefined);

    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }

  return JSON.stringify(value);
};

// No crypto: this hash also runs in Jint.
const cyrb53 = (text: string): string => {
  const { imul } = Math;

  /* eslint-disable no-restricted-syntax -- runs per character of a whole document, and
     fields of an object cost the servers' engines twice as much. */
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let index = 0; index < text.length; index++) {
    const ch = text.charCodeAt(index);

    h1 = imul(h1 ^ ch, 2654435761);
    h2 = imul(h2 ^ ch, 1597334677);
  }
  /* eslint-enable no-restricted-syntax */
  h1 = imul(h1 ^ (h1 >>> 16), 2246822507) ^ imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = imul(h2 ^ (h2 >>> 16), 2246822507) ^ imul(h1 ^ (h1 >>> 13), 3266489909);

  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
};

type TextHash = (text: string) => string | undefined;

const host: { hash?: TextHash } = {};

/** Gives a host's own cyrb53: the loop above is slow in the servers' engines. It may answer undefined. */
export const useHostHash = (hash: TextHash): void => {
  host.hash = hash;
};

export const hashText = (text: string): string => `h${host.hash?.(text) ?? cyrb53(text)}`;

export const contentRevision = (doc: OutputData): string => hashText(canonicalJson(doc));
