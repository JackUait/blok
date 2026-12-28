/**
 * The read-write loop law: a loop never reads layout, computed styles or
 * animations and writes to the page in the same round. After a write, each such
 * read makes the browser style the page again. The skin tone of the emoji
 * picker did that 304 times in one task, and the page hung for seconds.
 *
 * Read everything first with `readThenWrite`. The scan sees the loop's own body
 * and the functions of the same file it calls directly.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');

/** Loops that still do both, or write only to elements off the page. The counts only go down. */
const KNOWN: Record<string, number> = {
  // Writes only to copies that are not on the page yet.
  'src/components/modules/drag/utils/frozenPaint.ts': 1,
  'src/components/utils/notifier/draw.ts': 1,
  // One round per person in the room.
  'src/components/modules/collaboration/presence-avatars.ts': 1,
  'src/components/modules/collaboration/presence-carets.ts': 1,
  // The next line's breaks are measured after the split of the one before.
  'src/components/selection/fake-background/wrappers.ts': 1,
  // Drag copies and arrows: one round per carried row or arrow. To fix.
  'src/tools/database/database-calendar-view.ts': 1,
  'src/tools/database/database-card-drag.ts': 1,
  'src/tools/database/database-form-question-drag.ts': 1,
  'src/tools/database/database-gallery-view.ts': 1,
  'src/tools/database/database-table-row-drag.ts': 1,
  'src/tools/database/database-table-view.ts': 1,
  'src/tools/database/database-timeline-view.ts': 2,
  // Tables: one round per row, handle or grip. To fix.
  'src/tools/table/table-fullscreen.ts': 1,
  'src/tools/table/table-resize.ts': 1,
  'src/tools/table/table-row-col-controls.ts': 3,
  'src/tools/table/table-row-col-drag.ts': 2,
  'src/tools/table/table-row-snap.ts': 1,
  // Slide text is fitted line by line.
  'src/tools/file/pptx/renderer/TextRenderer.ts': 1,
};

const READ = /^(getAnimations|getBoundingClientRect|getClientRects|getComputedStyle|innerText|checkVisibility|offset(Width|Height|Top|Left|Parent)|(client|scroll)(Width|Height|Top|Left))$/;
const WRITE = /^(textContent|innerHTML|className|cssText|setAttribute|removeAttribute|toggleAttribute|setProperty|removeProperty|append|appendChild|prepend|before|after|remove|replaceChildren|replaceWith|insertBefore|insertAdjacentElement|insertAdjacentHTML|animate)$/;
const CLASS_WRITE = /^(add|remove|toggle)$/;
const EACH = /^(forEach|map|reduce|filter|flatMap|some|every|find|findIndex|sort)$/;

interface Facts {
  reads: boolean;
  writes: boolean;
  calls: Set<string>;
}

const isFunctionValue = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

const isAssigned = (node: ts.Node): boolean =>
  ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;

const isCalled = (node: ts.Node): boolean => ts.isCallExpression(node.parent) && node.parent.expression === node;

/** `list.forEach((item) => …)`: the callback runs within the round. */
const isEachCallback = (node: ts.Node): boolean => ts.isCallExpression(node.parent)
  && node.parent.arguments[0] === node
  && ts.isPropertyAccessExpression(node.parent.expression)
  && EACH.test(node.parent.expression.name.text);

const isWrite = (node: ts.PropertyAccessExpression): boolean => {
  const name = node.name.text;
  const owner = node.expression.getText();

  if (isAssigned(node)) {
    return WRITE.test(name) || /(^|\.)(style|\w+Style)$/.test(owner);
  }

  return isCalled(node) && (CLASS_WRITE.test(name) && owner.endsWith('classList')
    || WRITE.test(name) && (name !== 'remove' || (node.parent as ts.CallExpression).arguments.length === 0));
};

const factsOf = (root: ts.Node): Facts => {
  const facts: Facts = { reads: false, writes: false, calls: new Set() };
  const visit = (node: ts.Node): void => {
    // A handler made in the loop does not run in it.
    if (node !== root && isFunctionValue(node) && !isEachCallback(node)) {
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      facts.reads ||= READ.test(node.name.text) && !isAssigned(node);
      facts.writes ||= isWrite(node);
      if (node.expression.kind === ts.SyntaxKind.ThisKeyword && isCalled(node)) {
        facts.calls.add(node.name.text);
      }
    }
    if (ts.isIdentifier(node) && isCalled(node)) {
      facts.reads ||= READ.test(node.text);
      facts.calls.add(node.text);
    }
    ts.forEachChild(node, visit);
  };

  visit(root);

  return facts;
};

const loopBody = (node: ts.Node): ts.Node | null => {
  if (ts.isIterationStatement(node, false)) {
    return node.statement;
  }

  return isFunctionValue(node) && isEachCallback(node) ? node : null;
};

/** The first lines of the loops in `source` that read and write in one round. */
const loopsThatReadAndWrite = (source: string, file = 'example.ts'): number[] => {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const functions = new Map<string, Facts>();
  const collect = (node: ts.Node): void => {
    if ((ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node)) && node.body !== undefined && node.name !== undefined) {
      functions.set(node.name.getText(), factsOf(node.body));
    }
    if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.initializer !== undefined && isFunctionValue(node.initializer)) {
      functions.set(node.name.getText(), factsOf(node.initializer));
    }
    ts.forEachChild(node, collect);
  };
  const found: number[] = [];
  const search = (node: ts.Node): void => {
    const body = loopBody(node);

    if (body !== null) {
      const own = factsOf(body);
      const all = [own, ...[...own.calls].flatMap((name) => functions.get(name) ?? [])];

      if (all.some(({ reads }) => reads) && all.some(({ writes }) => writes)) {
        found.push(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
      }
    }
    ts.forEachChild(node, search);
  };

  collect(tree);
  search(tree);

  return found;
};

const sources = (): string[] => [
  'src',
  ...readdirSync(join(REPO_ROOT, 'packages')).map((name) => `packages/${name}/src`),
].flatMap((dir) => {
  try {
    return readdirSync(join(REPO_ROOT, dir), { recursive: true, encoding: 'utf8' }).map((name) => `${dir}/${name}`);
  } catch {
    // A package without a src folder.
    return [];
  }
}).filter((file) => /\.tsx?$/.test(file) && !/\.d\.ts$|\.test\.|^src\/playground\//.test(file));

describe('read-write loop law', () => {
  it('sees a read and a write in one round, also through a function of the same file', () => {
    expect(loopsThatReadAndWrite('for (const el of all) { el.style.width = `${el.offsetWidth}px`; }')).toEqual([1]);
    expect(loopsThatReadAndWrite(`
      const paint = (el) => { el.getAnimations().forEach((a) => a.cancel()); el.textContent = 'x'; };
      all.forEach((el) => { paint(el); });
    `)).toEqual([3]);
  });

  it('leaves alone a loop that only reads, and a handler the loop only makes', () => {
    expect(loopsThatReadAndWrite('const sizes = all.map((el) => el.offsetWidth);')).toEqual([]);
    expect(loopsThatReadAndWrite('all.forEach((el) => { el.setAttribute("a", ""); el.addEventListener("click", () => el.offsetWidth); });')).toEqual([]);
    expect(loopsThatReadAndWrite('readThenWrite(all, (el) => el.offsetWidth, (el, width) => el.setAttribute("a", width));')).toEqual([]);
  });

  it('finds no loop beyond the known ones', () => {
    const files = sources();
    const found = Object.fromEntries(files.flatMap((file) => {
      const lines = loopsThatReadAndWrite(readFileSync(join(REPO_ROOT, file), 'utf8'), file);

      return lines.length === 0 ? [] : [[file, lines]];
    }));
    const wrong = [...new Set([...Object.keys(found), ...Object.keys(KNOWN)])]
      .filter((file) => (found[file]?.length ?? 0) !== (KNOWN[file] ?? 0))
      .map((file) => `${file}: lines ${found[file]?.join(', ') ?? 'none'}, known ${KNOWN[file] ?? 0}`);

    expect(files.length).toBeGreaterThan(500);
    expect(wrong, 'Read first with readThenWrite. Fewer than known: lower the number.').toEqual([]);
  }, 60_000);
});
