import { describe, expect, it } from 'vitest';
import routes from './routes';

type Entry = { id?: string; path?: string; index?: boolean; file: string };

const entries = routes as Entry[];

const SPLAT = '*';

describe('route table', () => {
  it('gives every route a unique id', () => {
    const ids = entries.map((entry) => entry.id ?? entry.file);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('gives every route a unique path', () => {
    const paths = entries.map((entry) => entry.path ?? (entry.index ? '' : SPLAT));
    expect(paths.length).toBe(new Set(paths).size);
  });

  it('keeps a single catch-all so an unknown path renders the 404 page', () => {
    expect(entries.filter((entry) => entry.path === SPLAT)).toHaveLength(1);
  });
});
