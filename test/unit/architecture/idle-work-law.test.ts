/**
 * Law: work that waits for an idle page goes through `src/components/utils/slices.ts`.
 *
 * One idle callback per block or feature has no common budget and no order.
 * If this fails, use `whenIdle` or `setupSlicesOf` instead of the browser call.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');

const ALLOWED = [
  // The fence that resolves isReady, not background work.
  'src/components/modules/renderer.ts',
  'src/components/polyfills.ts',
  'src/components/utils/slices.ts',
];

const SKIPPED = /(^|\/)(node_modules|dist|stories|fixtures)(\/|$)|\.(test|spec)\.tsx?$/;

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');

const usesIdleCallback = (code: string): boolean => /\b(request|cancel)IdleCallback\b/.test(withoutComments(code));

const filesUsingIt = ['src', 'packages'].flatMap((dir) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .map((file) => join(dir, file).split('\\').join('/'))
  .filter((file) => /\.(ts|tsx|js|mjs|vue|svelte)$/.test(file) && !SKIPPED.test(file)))
  .filter((file) => usesIdleCallback(readFileSync(join(ROOT, file), 'utf8')));

describe('idle work law', () => {
  it('calls requestIdleCallback only in the shared scheduler, its polyfill and the ready fence', () => {
    expect(filesUsingIt.sort()).toEqual(ALLOWED);
  });

  it('sees every way to reach it, and not a comment', () => {
    expect(usesIdleCallback('window.requestIdleCallback(run)')).toBe(true);
    expect(usesIdleCallback("if ('requestIdleCallback' in window) {}")).toBe(true);
    expect(usesIdleCallback('const later = globalThis.cancelIdleCallback;')).toBe(true);
    expect(usesIdleCallback('// waits for requestIdleCallback\n/** requestIdleCallback */ run();')).toBe(false);
  });
});
