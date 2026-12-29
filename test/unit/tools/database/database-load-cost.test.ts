import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PropertyDefinition } from '../../../../src/tools/database/types';
import { buildTool, destroyBuiltDatabases, fakeRow, makeDoc, SCHEMA, tableData } from './tier3-harness';

const UNIQUE_ID: PropertyDefinition = { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a5' };

/** How often opening a database of `count` rows reads a row block's id. */
const idReads = (count: number, schema: PropertyDefinition[]): number => {
  const reads = { count: 0 };
  const rows = Array.from({ length: count }, (_, i) => {
    const id = `r${i}`;
    const row = fakeRow(id, 'db', { title: `Row ${i}` }, `a${String(i).padStart(4, '0')}`);

    Object.defineProperty(row.block, 'id', {
      get: () => {
        reads.count += 1;

        return id;
      },
    });

    return row;
  });
  const doc = makeDoc([]);

  rows.forEach((row, i) => {
    doc.rows.set(`r${i}`, row);
    doc.order.push(`r${i}`);
  });
  buildTool(doc, {}, tableData(schema));
  expect(rows[count - 1].data.properties.uid).toBe(schema.includes(UNIQUE_ID) ? count : undefined);

  return reads.count;
};

describe('opening a database with many rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each([
    ['without an ID property', SCHEMA],
    ['with an ID property', [...SCHEMA, UNIQUE_ID]],
  ])('looks at each row a fixed number of times, %s', (_name, schema) => {
    const few = idReads(10, schema);
    const many = idReads(100, schema);

    expect(many).toBeLessThanOrEqual(few * 10);
  });
});
