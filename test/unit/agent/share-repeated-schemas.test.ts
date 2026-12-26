// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { shareRepeatedSchemas } from '../../../src/agent/schema-walk';

const ID = { type: 'string', minLength: 1, description: 'A block id.' };

describe('shareRepeatedSchemas', () => {
  it('moves a repeated schema into defs, named after the property it sits under', () => {
    const root = { type: 'object', properties: { a: { type: 'object', properties: { id: ID } }, b: { type: 'object', properties: { id: ID, n: {} } } } };
    const defs: Record<string, unknown> = {};

    shareRepeatedSchemas(root, defs, 20);

    expect(defs).toEqual({ id: ID });
    expect(root.properties.a.properties.id).toEqual({ $ref: '#/$defs/id' });
    expect(root.properties.b.properties.id).toEqual({ $ref: '#/$defs/id' });
  });

  it('leaves a schema that appears once, or is shorter than the minimum, in place', () => {
    const small = { type: 'integer' };
    const root = { type: 'object', properties: { a: ID, b: small, c: small } };
    const defs: Record<string, unknown> = {};

    shareRepeatedSchemas(root, defs, 20);

    expect(defs).toEqual({});
    expect(root.properties).toEqual({ a: ID, b: small, c: small });
  });

  it('shares the bigger repeat first and keeps an existing def name free', () => {
    const position = { oneOf: [{ type: 'object', properties: { before: ID } }, { type: 'object', properties: { after: ID } }] };
    const root = { type: 'object', properties: { x: { type: 'object', properties: { position } }, y: { type: 'object', properties: { position, n: {} } } } };
    const defs: Record<string, unknown> = { position: { type: 'null' } };

    shareRepeatedSchemas(root, defs, 20);

    expect(defs.position).toEqual({ type: 'null' });
    expect(root.properties.x.properties.position).toEqual({ $ref: '#/$defs/position_2' });
    expect(defs.position_2).toEqual({
      oneOf: [{ type: 'object', properties: { before: { $ref: '#/$defs/before' } } }, { type: 'object', properties: { after: { $ref: '#/$defs/before' } } }],
    });
  });

  it('writes a schema again only when one inside it moved', () => {
    const repeated = (index: number): Record<string, unknown> => ({ type: 'string', description: `A description, number ${index}.` });
    const group = (index: number): Record<string, unknown> => ({ type: 'object', properties: { a: repeated(index), b: { type: 'object', properties: { c: repeated(index) } } } });
    const root = { type: 'object', properties: Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`p${index}`, group(index)])) };
    const defs: Record<string, unknown> = {};
    const stringify = vi.spyOn(JSON, 'stringify');

    shareRepeatedSchemas(root, defs, 20);
    const calls = stringify.mock.calls.length;

    stringify.mockRestore();
    expect(Object.keys(defs)).toHaveLength(40);
    expect(root.properties.p3).toEqual({ type: 'object', properties: { a: { $ref: '#/$defs/a_34' }, b: { type: 'object', properties: { c: { $ref: '#/$defs/a_34' } } } } });
    // 160 schemas; 40 times one is moved out of 2 others.
    expect(calls).toBeLessThan(500);
  });
});
