/**
 * The remove-together law: core never removes blocks one by one in a loop. Each
 * removal writes the document, and a table that loses a line saves every cell.
 * `BlockManager.removeTogether` writes once, and a table saves once.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');

/** Loops that still remove one by one. The counts only go down. */
const KNOWN: Record<string, number> = {
  // A delete over blocks. To fix.
  'src/components/modules/blockEvents/composers/blockSelectionKeys.ts': 2,
  // Blocks turned into one. To fix.
  'src/components/modules/toolbar/blockSettings.ts': 1,
};

const EACH = /^(forEach|map|flatMap)$/;

const isRemoval = (node: ts.Node): boolean =>
  ts.isCallExpression(node) && /(^|\.)BlockManager\.removeBlock$/.test(node.expression.getText());

/** A loop's own body, or a callback that runs once for each item. */
const isRound = (node: ts.Node): boolean => ts.isIterationStatement(node, false)
  || (ts.isArrowFunction(node) && ts.isCallExpression(node.parent)
    && ts.isPropertyAccessExpression(node.parent.expression) && EACH.test(node.parent.expression.name.text));

const removalsInLoops = (name: string, code: string): number => {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node, inRound: boolean): void => {
    if (inRound && isRemoval(node)) {
      found.push(node);
    }
    const isOwnWork = ts.isFunctionLike(node) && !isRound(node);

    ts.forEachChild(node, child => visit(child, isRound(node) || (inRound && !isOwnWork)));
  };

  visit(ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true), false);

  return found.length;
};

const sources = (dir: string): string[] => readdirSync(join(REPO_ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.ts'))
  .map(file => join(dir, file));

describe('the remove-together law', () => {
  it('sees a removal in a loop and in a callback, and no other', () => {
    expect(removalsInLoops('a.ts', 'for (const b of list) { await this.Blok.BlockManager.removeBlock(b); }')).toBe(1);
    expect(removalsInLoops('a.ts', 'list.forEach(b => void BlockManager.removeBlock(b, true));')).toBe(1);
    expect(removalsInLoops('a.ts', 'run(() => { void BlockManager.removeBlock(b); });')).toBe(0);
    expect(removalsInLoops('a.ts', 'list.forEach(b => b.on(() => { void BlockManager.removeBlock(b); }));')).toBe(0);
  });

  it('holds in core', () => {
    const counts = sources('src/components')
      .map((file): [string, number] => [file, removalsInLoops(file, readFileSync(join(REPO_ROOT, file), 'utf8'))])
      .filter(([, count]) => count > 0);

    expect(Object.fromEntries(counts)).toEqual(KNOWN);
  });
});
