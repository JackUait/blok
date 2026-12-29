import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { matchesShortcut, Shortcut } from '../../../../src/components/utils/shortcut';
import { usePlatform } from '../../helpers/platform';

const CTRL = { ctrlKey: true };
const CMD = { metaKey: true };
const BOTH = { ctrlKey: true, metaKey: true };

const down = (letter: string, init: KeyboardEventInit): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: letter.toLowerCase(), code: `Key${letter}`, bubbles: true, cancelable: true, ...init });

/** Whether a registered shortcut runs, and whether `matchesShortcut` agrees. */
const fires = (name: string, event: KeyboardEvent): boolean => {
  const callback = vi.fn();
  const element = document.createElement('div');
  const shortcut = new Shortcut({ name, on: element, callback });

  element.dispatchEvent(event);
  shortcut.remove();
  const ran = callback.mock.calls.length > 0;

  expect(matchesShortcut(name, event)).toBe(ran);

  return ran;
};

describe('shortcut names on each system', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each(['mac', 'ipad', 'iphone'] as const)('%s: Control belongs to the text', (platform) => {
    beforeEach(() => {
      usePlatform(platform);
    });

    it.each(['A', 'B', 'D', 'E', 'F', 'H', 'K', 'L', 'N', 'O', 'P', 'T', 'V', 'Y'])('Control+%s does not run a CMD shortcut, Command does', (letter) => {
      expect(fires(`CMD+${letter}`, down(letter, CTRL))).toBe(false);
      expect(fires(`CMD+${letter}`, down(letter, CMD))).toBe(true);
    });

    it.each(['CMD', 'COMMAND', 'WINDOWS', 'cmd'])('%s+SHIFT+D is Command only', (name) => {
      expect(fires(`${name}+SHIFT+D`, down('D', { ...CTRL, shiftKey: true }))).toBe(false);
      expect(fires(`${name}+SHIFT+D`, down('D', { ...CMD, shiftKey: true }))).toBe(true);
    });

    it('Control+Command+D is the system\'s look up, not CMD+D', () => {
      expect(fires('CMD+D', down('D', BOTH))).toBe(false);
    });

    it.each(['CTRL', 'CONTROL'])('a tool that names %s keeps Control, and Command as before', (name) => {
      expect(fires(`${name}+M`, down('M', CTRL))).toBe(true);
      expect(fires(`${name}+M`, down('M', CMD))).toBe(true);
    });

    it('a name with CTRL and CMD needs both, as its label ⌃⌘ says', () => {
      expect(fires('CTRL+CMD+M', down('M', BOTH))).toBe(true);
      expect(fires('CTRL+CMD+M', down('M', CTRL))).toBe(false);
      expect(fires('CTRL+CMD+M', down('M', CMD))).toBe(false);
    });
  });

  describe.each(['windows', 'linux'] as const)('%s: nothing changes', (platform) => {
    beforeEach(() => {
      usePlatform(platform);
    });

    it.each(['CMD', 'CTRL', 'COMMAND', 'CONTROL', 'WINDOWS', 'CTRL+CMD'])('%s+D runs with Ctrl, with Win and with both', (name) => {
      expect(fires(`${name}+D`, down('D', CTRL))).toBe(true);
      expect(fires(`${name}+D`, down('D', CMD))).toBe(true);
      expect(fires(`${name}+D`, down('D', BOTH))).toBe(true);
    });

    // AltGr reports Ctrl and Alt held.
    it('AltGr+E matches only a name with ALT', () => {
      const altGr = (): KeyboardEvent => down('E', { ctrlKey: true, altKey: true, modifierAltGraph: true });
      const callback = vi.fn();
      const element = document.createElement('div');

      new Shortcut({ name: 'CMD+E', on: element, callback });
      element.dispatchEvent(altGr());

      expect(callback).not.toHaveBeenCalled();
      expect(fires('CMD+ALT+E', altGr())).toBe(true);
    });
  });

  describe('keys named by a word', () => {
    it.each([
      ['BACKSLASH', 'Backslash', '\\'],
      ['SLASH', 'Slash', '/'],
    ])('%s is a key of its own, with Command on a Mac and Ctrl elsewhere', (name, code, key) => {
      usePlatform('mac');
      expect(fires(`CMD+${name}`, new KeyboardEvent('keydown', { code, key, ...CMD }))).toBe(true);
      expect(fires(`CMD+${name}`, new KeyboardEvent('keydown', { code, key, ...CTRL }))).toBe(false);
      usePlatform('windows');
      expect(fires(`CMD+${name}`, new KeyboardEvent('keydown', { code, key, ...CTRL }))).toBe(true);
      expect(fires(`CMD+${name}`, new KeyboardEvent('keydown', { code: 'KeyB', key: 'b', ...CTRL }))).toBe(false);
    });
  });

  describe('AltGr writes a character, so it runs no shortcut without ALT', () => {
    const runs = (init: KeyboardEventInit): boolean => {
      const callback = vi.fn();
      const element = document.createElement('div');

      new Shortcut({ name: 'CMD+BACKSLASH', on: element, callback });
      element.dispatchEvent(new KeyboardEvent('keydown', init));

      return callback.mock.calls.length > 0;
    };

    it.each([
      ['Windows, German: AltGr and the key right of 0', { key: '\\', code: 'Minus', ctrlKey: true, altKey: true, modifierAltGraph: true }],
      ['Windows: AltGr and the backslash key', { key: '|', code: 'Backslash', ctrlKey: true, altKey: true, modifierAltGraph: true }],
      ['Linux: AltGr alone', { key: '\\', code: 'Backslash', modifierAltGraph: true }],
      ['Linux: AltGr with Ctrl, which reports no Alt', { key: '\\', code: 'Backslash', ctrlKey: true, modifierAltGraph: true }],
    ])('%s', (_name, init) => {
      usePlatform('windows');
      expect(runs(init)).toBe(false);
      expect(runs({ key: '\\', code: 'Backslash', ctrlKey: true })).toBe(true);
    });
  });
});
