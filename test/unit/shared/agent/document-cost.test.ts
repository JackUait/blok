// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { canonicalJson, contentRevision } from '../../../../src/shared/agent/revision';
import { copyValue, DocSnapshot } from '../../../../src/shared/agent/snapshot';

import type { OutputData } from '../../../../types/data-formats/output-data';

const documentOf = (count: number): OutputData => ({
  blocks: Array.from({ length: count }, (_, index) => ({
    id: `b${index}`, type: 'paragraph', data: { text: [{ text: `Line ${index}`, marks: { bold: true } }] },
  })),
});

// The servers' own JavaScript engines run this on every agent call, and pay for each list and closure.
describe('copying and hashing a document', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('makes no list of entries per object', () => {
    const snapshot = DocSnapshot.fromOutput(documentOf(50));
    const calls = [vi.spyOn(Object, 'entries'), vi.spyOn(Object, 'fromEntries')];

    contentRevision(snapshot.clone().toOutput());

    expect(calls.map(call => call.mock.calls.length)).toEqual([0, 0]);
  });

  it('copies a "__proto__" key as data', () => {
    const value: unknown = JSON.parse('{"2":1,"__proto__":{"a":[{"b":null}]},"1":2}');
    const copy = copyValue(value);

    expect(JSON.stringify(copy)).toBe(JSON.stringify(value));
    expect(copy).toEqual(value);
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
  });

  it('keeps the revision it gave before', () => {
    const doc: unknown = JSON.parse('{"title":"漢😀\\ud800","blocks":[{"type":"x","id":"a","data":{"__proto__":{"b":1},"z":[1.5,null,"q\\"",true,{}],"a":[]}}]}');

    expect(contentRevision(doc as OutputData)).toBe('hca12359e9ac03');
    expect(contentRevision(documentOf(3))).toBe('heeb0fe6aec3f2');
    expect(canonicalJson({ b: undefined, a: [undefined, { d: 1, c: -0 }] })).toBe('{"a":[,{"c":0,"d":1}]}');
    expect(canonicalJson(undefined)).toBeUndefined();
  });
});
