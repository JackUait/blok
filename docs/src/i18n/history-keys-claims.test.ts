import { describe, expect, it } from 'vitest';
import en from './en.json';

// On macOS Blok undoes with Cmd+Z and redoes with Cmd+Shift+Z; the Ctrl chords do nothing there.
describe('demo undo and redo titles name the macOS keys too', () => {
  it('en.json', () => {
    expect(en.demo.undoTitle).toContain('⌘Z');
    expect(en.demo.redoTitle).toContain('⌘⇧Z');
  });
});
