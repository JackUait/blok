import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const CONTROLS = new Set(['preventDefault', 'stopPropagation', 'stopImmediatePropagation']);

const awaitsIn = (node: ts.Node): boolean =>
  !ts.isFunctionLike(node) && (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier !== undefined) || (ts.forEachChild(node, (child) => awaitsIn(child) || undefined) ?? false));

const leaves = (statement: ts.Statement | undefined): boolean => {
  if (statement === undefined) {
    return false;
  }
  if (ts.isBlock(statement)) {
    return leaves(statement.statements.at(-1));
  }

  return ts.isReturnStatement(statement) || ts.isThrowStatement(statement);
};

/** Whether a branch makes the same call itself before its first await. */
const callsFirst = (branch: ts.Statement, call: string): boolean => {
  const statements = ts.isBlock(branch) ? [...branch.statements] : [branch];
  const own = statements.findIndex((one) => ts.isExpressionStatement(one) && one.expression.getText() === call);

  return own >= 0 && !statements.slice(0, own).some(awaitsIn);
};

/** Whether the call can run after an await inside this earlier statement, and nothing was stopped before. */
const passesOnAwait = (statement: ts.Statement, call: string): boolean => {
  if (!ts.isIfStatement(statement)) {
    return awaitsIn(statement);
  }
  const branches = [statement.thenStatement, statement.elseStatement].filter((branch) => branch !== undefined);

  return awaitsIn(statement.expression) || branches.some((branch) => awaitsIn(branch) && !leaves(branch) && !callsFirst(branch, call));
};

const comesAfterAwait = (call: ts.Node, text = call.getText()): boolean => {
  const parent = call.parent;

  if (parent === undefined || ts.isFunctionLike(call)) {
    return false;
  }
  if (ts.isBlock(parent) || ts.isCaseClause(parent)) {
    const earlier = parent.statements.slice(0, parent.statements.findIndex((one) => one === call));

    if (earlier.some((one) => passesOnAwait(one, text))) {
      return true;
    }
  }
  if (ts.isIfStatement(parent) && call !== parent.expression && awaitsIn(parent.expression)) {
    return true;
  }

  return comesAfterAwait(parent, text);
};

const lateCalls = (code: string): string[] => {
  const file = ts.createSourceFile('file.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && CONTROLS.has(node.expression.name.text) && comesAfterAwait(node)) {
      found.push(`${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${node.getText()}`);
    }
    ts.forEachChild(node, visit);
  };

  visit(file);

  return found;
};

/**
 * Firefox does its own part of an event as soon as the listeners return. After
 * an await, preventDefault() still sets `defaultPrevented` but stops nothing.
 */
describe('an event is stopped before the first await', () => {
  it('sees a late call, and only a late call', () => {
    expect(lateCalls('async (e) => { await x(); e.preventDefault(); }')).toHaveLength(1);
    expect(lateCalls('async (e) => { const y = await x(); if (y) { e.stopPropagation(); } }')).toHaveLength(1);
    expect(lateCalls('async (e) => { if (await x()) { e.preventDefault(); } }')).toHaveLength(1);
    expect(lateCalls('async (e) => { if (a) { await x(); } e.preventDefault(); }')).toHaveLength(1);
    expect(lateCalls('async (e) => { if (a) { await x(); return; } e.preventDefault(); }')).toEqual([]);
    expect(lateCalls('async (e) => { if (a) { e.preventDefault(); await x(); } e.preventDefault(); }')).toEqual([]);
    expect(lateCalls('async (e) => { if (a) { await x(); e.preventDefault(); } }')).toHaveLength(1);
    expect(lateCalls('async (e) => { e.preventDefault(); await x(); }')).toEqual([]);
    expect(lateCalls('async () => { await x(); on((e) => { e.preventDefault(); }); }')).toEqual([]);
  });

  it('holds in all source files', () => {
    const files = execFileSync('git', ['ls-files', 'src', 'packages/*/src'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'));
    const late = files.flatMap((file) => {
      const code = readFileSync(resolve(ROOT, file), 'utf8');

      // Parsing is slow, so only files that can break the rule are parsed.
      return code.includes('await') && [...CONTROLS].some((name) => code.includes(name)) ? lateCalls(code).map((call) => `${file}:${call}`) : [];
    });

    expect(files.length).toBeGreaterThan(500);
    expect(late).toEqual([]);
  });
});
