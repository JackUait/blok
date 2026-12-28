import { describe, expect, it } from 'vitest';

import { readThenWrite } from '../../../../src/components/utils/read-then-write';

describe('readThenWrite', () => {
  it('runs every read before the first write and hands each item its own value', () => {
    const log: string[] = [];

    readThenWrite(new Set(['a', 'b']), (item) => {
      log.push(`read ${item}`);

      return item.toUpperCase();
    }, (item, value) => log.push(`write ${item} ${value}`));

    expect(log).toEqual(['read a', 'read b', 'write a A', 'write b B']);
  });
});
