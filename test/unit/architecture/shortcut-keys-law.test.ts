/**
 * Law: every shortcut Blok registers can be pressed.
 *
 * A key name missing from KEY_CODES in src/components/utils/shortcut.ts matches
 * no key, and nothing reports it: the hint shows and the key does nothing.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { matchesShortcut } from '../../../src/components/utils/shortcut';

const ROOT = resolve(__dirname, '../../..');

/** A shortcut given to a tool or a listener: `shortcut = '…'`, `name: '…'`, `…_SHORTCUT = '…'`. */
const REGISTERED = /(?:\bshortcut|\bname|_SHORTCUT)\s*[:=]\s*'((?:(?:CMD|COMMAND|WINDOWS|CTRL|CONTROL|ALT|OPTION|SHIFT)\+)+[^'\s]+)'/g;

const CODES = [
  ...Array.from({ length: 26 }, (_, at) => `Key${String.fromCharCode(65 + at)}`),
  ...Array.from({ length: 10 }, (_, at) => `Digit${at}`),
  ...['Up', 'Down', 'Left', 'Right'].map((side) => `Arrow${side}`),
  'Backslash', 'Slash', 'Period', 'Comma', 'Semicolon', 'Quote', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight',
  'Backspace', 'Enter', 'Escape', 'Insert', 'Delete', 'Tab', 'Space',
];

const HELD = [{ metaKey: true }, { metaKey: true, ctrlKey: true }];

/** The physical keys that run a shortcut with all its modifiers held. */
const keysOf = (name: string): string[] => CODES.filter((code) => HELD.some((held) =>
  matchesShortcut(name, new KeyboardEvent('keydown', { code, shiftKey: true, altKey: true, ...held }))));

const filesUnder = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
  const path = `${dir}/${entry.name}`;

  if (entry.isDirectory()) {
    return filesUnder(path);
  }

  return /\.tsx?$/.test(path) && !/\.(stories|d)\.tsx?$/.test(path) ? [path] : [];
});

const names = [...new Set(filesUnder('src').flatMap((file) =>
  [...readFileSync(join(ROOT, file), 'utf8').matchAll(REGISTERED)].map(([, name]) => name)))].sort();

describe('shortcut keys law', () => {
  it('finds the shortcuts in the source', () => {
    expect(names).toEqual(expect.arrayContaining(['CMD+BACKSLASH', 'CMD+B', 'CMD+SHIFT+[', 'CMD+SHIFT+UP', 'CMD+D']));
  });

  it.each(names)('%s has exactly one key', (name) => {
    expect(keysOf(name)).toHaveLength(1);
  });

  it('would notice a name without a key', () => {
    expect(keysOf('CMD+NOSUCHKEY')).toEqual([]);
  });
});
