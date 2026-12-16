import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RULES K25: Cmd+Shift+Up/Down move a block selection through the same slots
 * a drag drops into. The keyboard plan must ask the drag's own predicates
 * which block takes a drop as its first child and which toggle is closed, and
 * `childTools` what may go inside. A copy of either rule would drift.
 */
const ROOT = path.resolve(__dirname, '../../..');
const MOVE = readFileSync(path.join(ROOT, 'src/components/modules/blockEvents/composers/selection-move.ts'), 'utf8');

describe('selection move slots are the drag slots (RULES K25)', () => {
  it('imports the drag\'s first-child and closed-toggle rules', () => {
    expect(MOVE).toMatch(/import \{[^}]*\bisCollapsedToggleBlock\b[^}]*\btakesDropAsFirstChild\b[^}]*\} from '\.\.\/\.\.\/drag\/utils\/toggleState'/);
  });

  it('asks childTools what may go inside', () => {
    expect(MOVE).toMatch(/import \{[^}]*\bisChildToolAllowed\b[^}]*\} from '\.\.\/\.\.\/\.\.\/utils\/child-tools'/);
  });

  it('never redefines a toggle or drop rule of its own', () => {
    expect(MOVE).not.toMatch(/data-blok-toggle-open|data-blok-drop-into|const (isCollapsedToggleBlock|takesDropAsFirstChild|isOpenToggleBlock)\b/);
  });
});
