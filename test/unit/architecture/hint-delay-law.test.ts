import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ARCHITECTURE LAW — a pointer never gets a hint instantly.
 *
 * A hint (tooltip) shows on hover after a wait, and on keyboard focus at once.
 * A focus that a press caused shows none. The tooltip module enforces it at
 * runtime; this law keeps call sites from working around it:
 *
 * 1. `showReadout` (no delay) is for live feedback during a gesture, never for
 *    a hover hint. Only the files in READOUT_USERS may import it, each with a
 *    reason.
 * 2. Every time comes from the tooltip module (USER, 2026-12-24): 180ms, and
 *    330ms for the controls in PASSED_CONTROLS. A view tab waits longer and the
 *    table's add bars not at all: hint-place-law.test.ts holds those. No number and no constant of
 *    its own at a call site, for showing or for leaving.
 * 3. No `focus` / `focusin` listener of a call site shows a hint. A click focuses
 *    its target too, and only the module's one listener tells the two apart.
 */

const SRC_ROOT = join(__dirname, '../../../src');
const TOOLTIP_MODULE = join(SRC_ROOT, 'components/utils/tooltip.ts');

const READOUT_USERS: Record<string, string> = {
  'tools/database/database-table-freeze-drag.ts': 'Live "Freeze N columns" readout while dragging the freeze divider.',
  'tools/table/table-add-controls.ts': 'Live "cols×rows" size readout while dragging the add-row/add-column button.',
  'tools/table/table-corner-drag.ts': 'Live "cols×rows" size readout while dragging the table corner.',
  'tools/table/table-row-col-controls.ts': 'Says why a drag of a merge-locked row/column was refused, at the moment it is refused.',
};

const PASSED_CONTROLS: Record<string, string> = {
  'components/modules/toolbar/plus-button.ts': 'The pointer crosses it on the way to the text.',
  'components/modules/toolbar/settings-toggler.ts': 'The pointer crosses it on the way to the text.',
  'playground/hint-gallery.ts': 'The page that shows both waits.',
};

/** The tooltip module, and the public API that hands a host's own options on. */
const TIME_OWNERS = new Set(['components/utils/tooltip.ts', 'components/modules/api/tooltip.ts']);

const HINT_EXPORTS = new Set(['show', 'onHover']);
const SHARED_WAITS = new Set(['PASSING_HINT_DELAY', 'TAB_HINT_DELAY']);
const FOCUS_EVENTS = new Set(['focus', 'focusin']);

const collect = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    if (statSync(full).isDirectory()) {
      collect(full, out);
    } else if (full.endsWith('.ts') && !full.endsWith('.d.ts')) {
      out.push(full);
    }
  }

  return out;
};

const importsTooltip = (file: string, specifier: string): boolean =>
  specifier.startsWith('.') && resolve(dirname(file), `${specifier}.ts`) === TOOLTIP_MODULE;

interface FileScan {
  rel: string;
  /** Local name → tooltip export name, for every value imported from the tooltip module. */
  bindings: Map<string, string>;
  source: ts.SourceFile;
}

const scanText = (file: string, text: string): FileScan => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const bindings = new Map<string, string>();

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }

    const named = statement.importClause?.namedBindings;

    if (statement.importClause?.isTypeOnly || named === undefined || !ts.isNamedImports(named)) {
      continue;
    }

    if (!importsTooltip(file, statement.moduleSpecifier.text)) {
      continue;
    }

    for (const element of named.elements) {
      bindings.set(element.name.text, (element.propertyName ?? element.name).text);
    }
  }

  return { rel: relative(SRC_ROOT, file), bindings, source };
};

const files = collect(SRC_ROOT).map((file) => scanText(file, readFileSync(file, 'utf8')));

const visit = (node: ts.Node, fn: (node: ts.Node) => void): void => {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
};

/** Name of the tooltip export a call goes to, if any (`show(...)`, `tooltipShow(...)`, `this.show(...)` inside the module). */
const hintCallee = (scanned: FileScan, call: ts.CallExpression): string | null => {
  if (ts.isIdentifier(call.expression)) {
    const exported = scanned.bindings.get(call.expression.text);

    return exported !== undefined && HINT_EXPORTS.has(exported) ? exported : null;
  }

  return null;
};

const callsHint = (scanned: FileScan, body: ts.Node): boolean => {
  let found = false;

  visit(body, (node) => {
    if (ts.isCallExpression(node) && hintCallee(scanned, node) !== null) {
      found = true;
    }
  });

  return found;
};

/** Body of a listener argument: an inline function, or a same-file `const name = () => …`. */
const listenerBody = (scanned: FileScan, handler: ts.Expression): ts.Node | null => {
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) {
    return handler.body;
  }

  if (!ts.isIdentifier(handler)) {
    return null;
  }

  let body: ts.Node | null = null;

  visit(scanned.source, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === handler.text &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      body = node.initializer.body;
    }
  });

  return body;
};

const lineOf = (scanned: FileScan, node: ts.Node): number =>
  scanned.source.getLineAndCharacterOfPosition(node.getStart()).line + 1;

const isApiHint = (call: ts.CallExpression): boolean =>
  ts.isPropertyAccessExpression(call.expression)
  && HINT_EXPORTS.has(call.expression.name.text)
  && ts.isPropertyAccessExpression(call.expression.expression)
  && call.expression.expression.name.text === 'tooltip';

/** The waits in one options object that do not come from the tooltip module. */
const ownWaits = (scanned: FileScan, options: ts.ObjectLiteralExpression): string[] => {
  const named = new Map(options.properties.map((property) => [property.name?.getText() ?? '', property]));

  return (named.has('duration') ? [] : ['delay', 'hideDelay']).flatMap((name) => {
    const property = named.get(name);
    const shared = property !== undefined && ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)
      && scanned.bindings.get(property.initializer.text) === 'PASSING_HINT_DELAY';

    return property === undefined || shared ? [] : [`${scanned.rel}:${lineOf(scanned, property)} ${property.getText()}`];
  });
};

/** The waits in one options object that do not come from the tooltip module. */
const ownWaits = (scanned: FileScan, options: ts.ObjectLiteralExpression): string[] => {
  const named = new Map(options.properties.map((property) => [property.name?.getText() ?? '', property]));

  return (named.has('duration') ? [] : ['delay', 'hideDelay']).flatMap((name) => {
    const property = named.get(name);
    const shared = property !== undefined && ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)
      && SHARED_WAITS.has(scanned.bindings.get(property.initializer.text) ?? '');

    return property === undefined || shared ? [] : [`${scanned.rel}:${lineOf(scanned, property)} ${property.getText()}`];
  });
};

/** Times that a file sets for its hints by itself. In a file with hints, an object with a time and no `duration` counts as options. */
const privateTimes = (scanned: FileScan): string[] => {
  const found: string[] = [];
  const nodes: ts.Node[] = [];

  if (TIME_OWNERS.has(scanned.rel) || scanned.rel.startsWith('stories/')) {
    return found;
  }
  visit(scanned.source, (node) => nodes.push(node));
  const hasHints = [...scanned.bindings.values()].some((name) => HINT_EXPORTS.has(name))
    || nodes.some((node) => ts.isCallExpression(node) && isApiHint(node));

  for (const node of nodes) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /HINT_DELAY/.test(node.name.text)) {
      found.push(`${scanned.rel}:${lineOf(scanned, node)} ${node.name.text}`);
    }
    if (hasHints && ts.isObjectLiteralExpression(node)) {
      found.push(...ownWaits(scanned, node));
    }
  }

  return found;
};

describe('hint delay law: hints wait for a pointer, and come at once for a key', () => {
  it('scans the files that use the tooltip', () => {
    expect(files.filter((f) => f.bindings.size > 0).length).toBeGreaterThan(10);
  });

  it('lets only the listed readout files import showReadout', () => {
    const importers = files
      .filter((f) => [...f.bindings.values()].includes('showReadout'))
      .map((f) => f.rel)
      .sort();

    expect(importers).toStrictEqual(Object.keys(READOUT_USERS).sort());
  });

  it('takes every hint time from the tooltip module', () => {
    expect(files.flatMap(privateTimes)).toStrictEqual([]);
  });

  it('gives the longer wait only to controls that people often pass', () => {
    expect(files.filter((f) => [...f.bindings.values()].includes('PASSING_HINT_DELAY')).map((f) => f.rel).sort())
      .toStrictEqual(Object.keys(PASSED_CONTROLS).sort());
  });

  it.each([
    ['a number', "show(el, 'x', { delay: 400 });"],
    ['a private constant', "const WAIT = 350; onHover(el, 'x', { delay: WAIT });"],
    ['its own time to leave', "onHover(el, 'x', { hideDelay: 55 });"],
    ['options from elsewhere', "const o = { delay: 400 }; onHover(el, 'x', o);"],
    ['the public API', "api.tooltip.onHover(el, 'x', { delay: 400 });"],
    ['a constant named like the shared one', 'const FILTER_HINT_DELAY_MS = 350;'],
  ])('catches %s', (_, code) => {
    expect(privateTimes(scanText(join(SRC_ROOT, 'tools/sample.ts'), `import { show, onHover } from '../components/utils/tooltip';\n${code}`))).toHaveLength(1);
  });

  it('shows a hint on focus from one place only, which asks for a key first', () => {
    const offenders: string[] = [];
    const inModule: string[] = [];

    for (const scanned of files) {
      const isTooltipModule = scanned.rel === relative(SRC_ROOT, TOOLTIP_MODULE);

      visit(scanned.source, (node) => {
        if (
          !ts.isCallExpression(node) ||
          !ts.isPropertyAccessExpression(node.expression) ||
          node.expression.name.text !== 'addEventListener'
        ) {
          return;
        }

        const [event, handler] = node.arguments;

        if (event === undefined || !ts.isStringLiteral(event) || !FOCUS_EVENTS.has(event.text) || handler === undefined) {
          return;
        }

        const body = listenerBody(scanned, handler);

        if (isTooltipModule) {
          inModule.push(body?.getText() ?? '');
        } else if (body !== null && callsHint(scanned, body)) {
          offenders.push(`${scanned.rel}:${lineOf(scanned, node)} '${event.text}' listener`);
        }
      });
    }

    expect(offenders).toStrictEqual([]);
    expect(inModule).toStrictEqual([expect.stringContaining('isKeyboardModality()')]);
  });
});
