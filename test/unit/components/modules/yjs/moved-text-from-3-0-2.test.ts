/**
 * A person on Blok 3.0.2, which never carries text, merges or splits a block
 * this person types in. The bytes are what a 3.0.2 editor with client id 2 sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';

const TWO_LINES = 'AREJACcBBmJsb2NrcwJwMQEoAAkAAmlkAXcCcDEoAAkABHR5cGUBdwlwYXJhZ3JhcGgnAAkABGRhdGEBJwAJAwR0ZXh0BgQACQQFRmlyc3QnAAkABXR1bmVzAScACQAKY29udGVudElkcwAnAQZibG9ja3MCcDIBKAAJDAJpZAF3AnAyKAAJDAR0eXBlAXcJcGFyYWdyYXBoJwAJDARkYXRhAScACQ8EdGV4dAYEAAkQBlNlY29uZCcACQwFdHVuZXMBJwAJDApjb250ZW50SWRzAAgBBHJvb3QCdwJwMXcCcDIA';
const ONE_LINE = 'AQkJACcBBmJsb2NrcwJwMQEoAAkAAmlkAXcCcDEoAAkABHR5cGUBdwlwYXJhZ3JhcGgnAAkABGRhdGEBJwAJAwR0ZXh0BgQACQQISGVhZFRhaWwnAAkABXR1bmVzAScACQAKY29udGVudElkcwAIAQRyb290AXcCcDEA';

const sentBy302 = {
  merge: {
    page: TWO_LINES,
    typedIn: ['p2', 'Second typed'],
    lines: ['FirstSecond typed'],
    updates: [
      'AQECAIQJCQZTZWNvbmQBCQIMDRoB',
    ],
  },
  split: {
    page: ONE_LINE,
    typedIn: ['p1', 'HeadTail typed'],
    lines: ['Head', 'Tail typed'],
    updates: [
      'AQoCACcBBmJsb2NrcwpmbmJoNGpSWFlFASgAAgACaWQBdwpmbmJoNGpSWFlFKAACAAR0eXBlAXcJcGFyYWdyYXBoJwACAARkYXRhAScAAgMEdGV4dAYEAAIEBFRhaWwnAAIABXR1bmVzAScAAgAKY29udGVudElkcwAoAAIACWNyZWF0ZWRBdAF7Qnorj8McMACICQ8BdwpmbmJoNGpSWFlFAQkBCQQ=',
    ],
  },
  'merge and undo': {
    page: TWO_LINES,
    typedIn: ['p2', 'Second typed'],
    lines: ['First', 'Second typed'],
    updates: [
      'AQECAIQJCQZTZWNvbmQBCQIMDRoB',
      'AQkCBqcJDAEoAAIGAmlkAXcCcDIoAAIGBHR5cGUBdwlwYXJhZ3JhcGgnAAIGBGRhdGEBJwACCQR0ZXh0BgQAAgoGU2Vjb25kJwACBgV0dW5lcwEnAAIGCmNvbnRlbnRJZHMAyAkZCRoBdwJwMgECAQAG',
    ],
  },
  'merge, undo and redo': {
    page: TWO_LINES,
    typedIn: ['p2', 'Second typed'],
    lines: ['FirstSecond typed'],
    updates: [
      'AQECAIQJCQZTZWNvbmQBCQIMDRoB',
      'AQkCBqcJDAEoAAIGAmlkAXcCcDIoAAIGBHR5cGUBdwlwYXJhZ3JhcGgnAAIGBGRhdGEBJwACCQR0ZXh0BgQAAgoGU2Vjb25kJwACBgV0dW5lcwEnAAIGCmNvbnRlbnRJZHMAyAkZCRoBdwJwMgECAQAG',
      'AQECFMQJCQIABlNlY29uZAECAQYO',
    ],
  },
} as const;

const bytes = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

const open = (page: string, clientId: number): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());
  const { doc } = store.blocksMap;

  if (doc !== null) {
    doc.clientID = clientId;
  }
  store.applyRemoteUpdate(bytes(page));

  return store;
};

const linesOf = (store: DocumentStore): string[] => store.orderedIds()
  .map((id) => String((store.toJSON().find((block) => block.id === id)?.data as { text?: string }).text));

const cases = (Object.keys(sentBy302) as Array<keyof typeof sentBy302>).flatMap((action) =>
  (['one by one', 'as one state'] as const).flatMap((way) => [1, 3].map((clientId) => ({ action, way, clientId }))));

describe('text typed while a person on 3.0.2 moves it', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(cases)('stays: $action, $way, client id $clientId', ({ action, way, clientId }) => {
    const { page, typedIn: [id, text], lines, updates } = sentBy302[action];
    const mine = open(page, clientId);
    const server = open(page, 9);

    mine.onUpdate((update) => server.applyRemoteUpdate(update));
    mine.updateBlockData(id, 'text', text);
    updates.forEach((update) => server.applyRemoteUpdate(bytes(update)));
    if (way === 'as one state') {
      mine.applyRemoteUpdate(server.encodeStateAsUpdate());
    } else {
      updates.forEach((update) => mine.applyRemoteUpdate(bytes(update)));
    }

    expect({ mine: linesOf(mine), server: linesOf(server) }).toEqual({ mine: lines, server: lines });
  });
});
