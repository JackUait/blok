import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentVersionId, parseVersionsManifest, versionHref } from './versions';

const v114 = { id: '1.14', label: '1.14', path: '/v/1.14/' };
const root = { id: '1.15', label: '1.15', path: '/' };

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('versionHref', () => {
  it('falls back to the target home in the same locale when the page does not exist there', () => {
    expect(versionHref(v114, '/ru/docs/audio', ['/', '/ru', '/docs/table', '/ru/docs/table'])).toBe('/v/1.14/ru/');
    expect(versionHref(v114, '/docs/audio', ['/', '/ru', '/docs/table'])).toBe('/v/1.14/');
  });

  // Docs from 3.0.0 on have no Russian tree.
  it('falls back to the English home when the target has no Russian tree', () => {
    expect(versionHref(root, '/ru/docs/table', ['/', '/docs/table'])).toBe('/');
    expect(versionHref(root, '/ru', ['/', '/docs/table'])).toBe('/');
  });

  it('keeps the page and the locale when the target has it', () => {
    expect(versionHref(v114, '/ru/docs/table', ['/', '/ru', '/ru/docs/table'])).toBe('/v/1.14/ru/docs/table/');
    expect(versionHref(root, '/docs/table', ['/', '/docs/table'])).toBe('/docs/table/');
  });

  it('assumes the page exists when the target page list is unknown', () => {
    expect(versionHref(v114, '/docs/table', null)).toBe('/v/1.14/docs/table/');
  });

  // The root ships only `404.html`; `<base>404/` is not a page there, and
  // pages.json never lists `/404`.
  it('sends the 404 page to the target home, even when the page list is unknown', () => {
    expect(versionHref(root, '/404', null)).toBe('/');
    expect(versionHref(v114, '/404', null)).toBe('/v/1.14/');
  });

  it('maps the home page to the target base', () => {
    expect(versionHref(v114, '/', ['/'])).toBe('/v/1.14/');
  });
});

describe('parseVersionsManifest', () => {
  it('accepts a well-formed manifest', () => {
    const json = { latest: '1.15', versions: [root, v114] };
    expect(parseVersionsManifest(json)).toEqual(json);
  });

  it('keeps the latest release number when it is a plain x.y.z', () => {
    expect(parseVersionsManifest({ latest: '1.15', latestRelease: '1.15.2', versions: [root] })?.latestRelease).toBe('1.15.2');
    expect(parseVersionsManifest({ latest: '1.15', latestRelease: '<b>', versions: [root] })?.latestRelease).toBeUndefined();
  });

  it('rejects anything malformed instead of throwing', () => {
    expect(parseVersionsManifest(null)).toBeNull();
    expect(parseVersionsManifest({ latest: '1.15' })).toBeNull();
    expect(parseVersionsManifest({ latest: '1.15', versions: [{ id: 1 }] })).toBeNull();
  });

  it.each(['/', '/v/1.14/'])('accepts the site path %s', (path) => {
    const json = { latest: '1.15', versions: [{ id: 'x', label: 'x', path }] };
    expect(parseVersionsManifest(json)).toEqual(json);
  });

  it.each(['//evil.com/', 'https://evil.com/', '/v/1.14', '/\\evil.com/', '/\t/evil.com/', '/\n/evil.com/'])('rejects an entry whose path is %s', (path) => {
    const json = { latest: '1.15', versions: [{ id: '1.15', label: '1.15', path }] };
    expect(parseVersionsManifest(json)).toBeNull();
  });
});

describe('currentVersionId', () => {
  it('reads the build-time version', () => {
    vi.stubEnv('VITE_DOCS_VERSION', '1.14');
    expect(currentVersionId()).toBe('1.14');
  });

  it('is latest when the build does not say', () => {
    vi.stubEnv('VITE_DOCS_VERSION', '');
    expect(currentVersionId()).toBe('latest');
  });
});
