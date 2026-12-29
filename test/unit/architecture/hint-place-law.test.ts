import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ARCHITECTURE LAW: where a hint stands (`ui-look.md`, "Where a hint stands").
 *
 * A live readout during a drag is not a hint, so it is not judged here.
 * 1. Every hint keeps the module's 6px. Only the files in OWN_GAPS pass a distance.
 * 2. Every file that shows hints is in SIDES with the side its place asks for.
 * 3. Only the controls in AT_ONCE show their hint with no wait, and only a view tab waits TAB_HINT_DELAY.
 */

const SRC_ROOT = join(__dirname, '../../../src');
const TOOLTIP_MODULE = join(SRC_ROOT, 'components/utils/tooltip.ts');
const HINT_EXPORTS = new Set(['show', 'onHover']);

const OWN_GAPS: Record<string, string> = {
  'tools/database/cells/select-editor.ts': 'A row sits 4px inside its picker: 10 from the row is 6 from the picker.',
  'tools/database/database-table-freeze-drag.ts': 'The hint follows the pointer, not the tall strip under it.',
  'tools/image/ui.ts': 'The ALT pill\'s two-line help hangs from the pill inside the picture.',
};

const AT_ONCE: Record<string, string> = {
  'tools/table/table-add-controls.ts': 'The bar shows only near the pointer, so reaching it is already on purpose.',
  'tools/table/table-corner-drag.ts': 'Nothing is drawn there: the hint is all that says what the corner does.',
};

/** `given`: the caller names the side. */
type Side = 'above' | 'below' | 'beside' | 'given';

const SIDES: Record<string, Side[]> = {
  // Tools on a block, the selection toolbar, databases and comments: above.
  'components/modules/collaboration/presence-avatars.ts': ['above'],
  'components/shared/color-picker.ts': ['above'],
  'components/utils/popover/components/popover-item/popover-item-default/popover-item-default.ts': ['above'],
  'tools/code/dom-builder.ts': ['above'],
  'tools/code/index.ts': ['above'],
  'tools/database/database-board-view.ts': ['above'],
  'tools/database/database-comments-panel.ts': ['above'],
  'tools/database/database-gallery-view.ts': ['above'],
  'tools/database/database-maplibre.ts': ['above'],
  'tools/database/database-table-view.ts': ['above'],
  'tools/database/database-template-menu.ts': ['above'],
  'tools/database/database-view-controls.ts': ['above'],
  'tools/link/embed/overlay.ts': ['above'],
  // The bars at the top, the gutter, the table's add bars, view tabs and pickers: below.
  'components/modules/assistant/assistant-bar.ts': ['below'],
  'components/modules/find/find-bar.ts': ['below'],
  'components/modules/toolbar/plus-button.ts': ['below'],
  'components/modules/toolbar/settings-toggler.ts': ['below'],
  'tools/callout/emoji-picker/index.ts': ['below'],
  'tools/database/database-chart-view.ts': ['below'],
  'tools/database/database-dashboard-view.ts': ['below'],
  'tools/database/database-feed-view.ts': ['below'],
  'tools/database/database-list-view.ts': ['below'],
  'tools/database/database-map-view.ts': ['below'],
  'tools/database/database-view-settings-panel.ts': ['below'],
  'tools/database/page-layout-builder.ts': ['below'],
  'tools/file/preview-chrome.ts': ['below'],
  'tools/list/todo-box.ts': ['below'],
  'tools/table/table-add-controls.ts': ['below'],
  'tools/table/table-corner-drag.ts': ['below'],
  'tools/table/table-fullscreen.ts': ['below'],
  // Rows and property names: beside.
  'tools/database/cells/select-editor.ts': ['beside'],
  'tools/database/database-property-type-popover.ts': ['beside'],
  'tools/database/database-table-freeze-drag.ts': ['beside'],
  'tools/database/property-hint.ts': ['beside'],
  // More than one place in one file.
  'tools/database/cells/display.ts': ['above', 'below'],
  // A tab below, a row of the tab list beside.
  'tools/database/database-tab-bar.ts': ['below', 'beside'],
  'tools/database/database-card-drawer.ts': ['above', 'below', 'given'],
  'tools/database/database-form-view.ts': ['below', 'beside'],
  'tools/database/database-property-menu.ts': ['below', 'beside', 'given'],
  'tools/image/ui.ts': ['above', 'below'],
  // Hands the side on.
  'components/modules/api/tooltip.ts': ['given'],
  'components/utils/popover/components/popover-item/popover-item.ts': ['given'],
};

interface HintCall {
  options: ts.Expression | undefined;
  source: ts.SourceFile;
}

const parse = (file: string, text: string): ts.SourceFile => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

const visit = (node: ts.Node, fn: (node: ts.Node) => void): void => {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
};

/** Local name → export name of what `source` imports from the tooltip module. */
const tooltipImports = (source: ts.SourceFile): Map<string, string> => {
  const found = new Map<string, string>();

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const { text } = statement.moduleSpecifier;
    const named = statement.importClause?.namedBindings;

    if (!text.startsWith('.') || resolve(dirname(source.fileName), `${text}.ts`) !== TOOLTIP_MODULE) continue;
    if (named === undefined || !ts.isNamedImports(named)) continue;
    named.elements.forEach((element) => found.set(element.name.text, (element.propertyName ?? element.name).text));
  }

  return found;
};

const hintCalls = (source: ts.SourceFile): HintCall[] => {
  const imports = tooltipImports(source);
  const calls: HintCall[] = [];

  visit(source, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && HINT_EXPORTS.has(imports.get(node.expression.text) ?? '')) {
      calls.push({ options: node.arguments[2], source });
    }
  });

  return calls;
};

/** The object an options argument is: written in place, or a `const` of the same file. */
const objectOf = (call: HintCall): ts.ObjectLiteralExpression | null => {
  const bare = (node: ts.Expression): ts.Expression => (ts.isAsExpression(node) ? bare(node.expression) : node);
  const { options, source } = call;

  if (options === undefined) return null;
  if (ts.isObjectLiteralExpression(options)) return options;
  const found: ts.ObjectLiteralExpression[] = [];

  visit(source, (node) => {
    if (!ts.isIdentifier(options) || !ts.isVariableDeclaration(node) || node.name.getText() !== options.text || node.initializer === undefined) return;
    const value = bare(node.initializer);

    if (ts.isObjectLiteralExpression(value)) found.push(value);
  });

  return found[0] ?? null;
};

const SIDE_OF: Record<string, Side> = { top: 'above', bottom: 'below', left: 'beside', right: 'beside' };

const sidesOf = (call: HintCall): Side[] => {
  if (call.options === undefined) return ['below'];
  const object = objectOf(call);

  if (object === null) return ['given'];
  const placement = object.properties.find((property) => property.name?.getText() === 'placement');

  if (placement === undefined) return ['below'];
  // The literals in it: a mirrored pair has both sides, a fallback has its default.
  const sides = [...placement.getText().matchAll(/'(top|bottom|left|right)'/g)].map(([, name]) => SIDE_OF[name]);

  return sides.length > 0 ? [...new Set(sides)] : ['given'];
};

const names = (source: ts.SourceFile, name: string): boolean => {
  let found = false;

  visit(source, (node) => {
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && node.name.getText() === name) found = true;
  });

  return found;
};

const sources = readdirSync(SRC_ROOT, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts') && !file.startsWith('stories/') && !file.startsWith('playground/'))
  .map((file) => join(SRC_ROOT, file))
  .filter((file) => file !== TOOLTIP_MODULE && /\/tooltip'/.test(readFileSync(file, 'utf8')))
  .map((file) => parse(file, readFileSync(file, 'utf8')))
  .concat([parse(join(SRC_ROOT, 'components/modules/api/tooltip.ts'), readFileSync(join(SRC_ROOT, 'components/modules/api/tooltip.ts'), 'utf8'))])
  .filter((source, index, all) => all.findIndex((other) => other.fileName === source.fileName) === index)
  .filter((source) => hintCalls(source).length > 0);
const rel = (source: ts.SourceFile): string => relative(SRC_ROOT, source.fileName);

describe('hint place law', () => {
  it('puts every hint on the side its place asks for', () => {
    const found = Object.fromEntries(sources.map((source) => [rel(source), [...new Set(hintCalls(source).flatMap(sidesOf))].sort()]));

    expect(found).toStrictEqual(SIDES);
  });

  it('keeps every hint at the shared distance', () => {
    const own = sources.filter((source) => hintCalls(source).some((call) => {
      const object = objectOf(call);

      return object?.properties.some((property) => ['gap', 'marginTop', 'marginLeft', 'marginRight'].includes(property.name?.getText() ?? '')) === true;
    }) || (names(source, 'gap') && hintCalls(source).some((call) => call.options !== undefined && objectOf(call) === null)));

    expect(own.map(rel).sort()).toStrictEqual(Object.keys(OWN_GAPS).sort());
  });

  it('skips the wait only on the table\'s add controls', () => {
    expect(sources.filter((source) => names(source, 'atOnce')).map(rel).sort()).toStrictEqual(Object.keys(AT_ONCE).sort());
  });

  it('gives the longest wait only to view tabs', () => {
    expect(sources.filter((source) => [...tooltipImports(source).values()].includes('TAB_HINT_DELAY')).map(rel))
      .toStrictEqual(['tools/database/database-tab-bar.ts']);
  });

  it.each<[string, string, Side[]]>([
    ['no options', "onHover(el, 'x');", ['below']],
    ['a side in place', "onHover(el, 'x', { placement: 'top' });", ['above']],
    ['a shared constant', "const TOP = { placement: 'top' } as const; onHover(el, 'x', TOP);", ['above']],
    ['a mirrored pair', "onHover(el, 'x', { placement: rtl ? 'left' : 'right' });", ['beside']],
    ['the caller\'s side', "onHover(el, 'x', options);", ['given']],
  ])('reads %s', (_, code, sides) => {
    const source = parse(join(SRC_ROOT, 'tools/sample.ts'), `import { onHover } from '../components/utils/tooltip';\n${code}`);

    expect(hintCalls(source).flatMap(sidesOf)).toStrictEqual(sides);
  });
});
