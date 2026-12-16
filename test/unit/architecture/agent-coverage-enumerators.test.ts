import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultBlockTools, defaultInlineTools } from '../../../src/tools';
import {
  actionUnionIds,
  apiIds,
  colorPickerModes,
  colorIds,
  dragIds,
  featureAnchorProblems,
  pasteHandlerIds,
  pasteMenuIds,
  pastePreprocessorIds,
  slashColorIds,
  enumerateActionUnions,
  enumerateInsert,
  enumerateTunes,
  formatIds,
  insertIds,
  keyIds,
  scanMenus,
  shortcutIds,
  toolOf,
  triggerFileIds,
  tuneIdsFromBlockSettings,
  tuneIdsFromToolsModule,
  typingHandlerIds,
  uiFileIds,
} from './agent-coverage/enumerators';
import { BLOCK_TOOL_CLASSES } from './agent-coverage/registry';
import {
  REPO_ROOT,
  SRC_ROOT,
  lineOf,
  parseFile,
  parseSource,
  propertyNamed,
  staticNames,
  toRepoPath,
  visit,
  walkTs,
} from './agent-coverage/scan';
import type { Capability } from './agent-coverage/scan';

const ids = (list: Capability[]): string[] => list.map((capability) => capability.id).sort();

const firstExpression = (code: string): ts.Expression => {
  const statement = parseSource(code).statements[0];

  if (statement === undefined || !ts.isExpressionStatement(statement)) {
    throw new Error('fixture must be one expression statement');
  }

  return statement.expression;
};

// Scans of the real source take over 5 s on a loaded CI runner.
const SCAN_TIMEOUT_MS = 60_000;

describe('agent coverage enumerators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('staticNames reads literals, templates and two-branch conditionals', () => {
    expect(staticNames(firstExpression("'image-caption';"))).toEqual(['image-caption']);
    expect(staticNames(firstExpression('`image-alignment-${a.value}`;'))).toEqual(['image-alignment-*']);
    expect(staticNames(firstExpression("type === 'row' ? 'table-duplicate-row' : 'table-duplicate-column';")))
      .toEqual(['table-duplicate-row', 'table-duplicate-column']);
    expect(staticNames(firstExpression('id;'))).toBeNull();
  });

  it('staticNames unwraps parentheses and rejects a conditional with a dynamic branch', () => {
    expect(staticNames(firstExpression('(`caption`);'))).toEqual(['caption']);
    expect(staticNames(firstExpression("flag ? id : 'caption';"))).toBeNull();
    expect(staticNames(firstExpression("flag ? 'caption' : id;"))).toBeNull();
  });

  it('scan helpers find named properties and retain source positions', () => {
    const source = parseSource("\nconst item = { ...rest, name: 'duplicate', get title() { return 'Title'; } };", 'items.ts');
    let item: ts.ObjectLiteralExpression | undefined;

    visit(source, (node) => {
      if (ts.isObjectLiteralExpression(node)) {
        item = node;
      }
    });

    if (item === undefined) {
      throw new Error('fixture must contain an object literal');
    }

    const name = propertyNamed(item, 'name');
    const title = propertyNamed(item, 'title');

    if (name === undefined || !ts.isPropertyAssignment(name) || title === undefined) {
      throw new Error('fixture must contain name and title properties');
    }

    expect(name.initializer.getText(source)).toBe("'duplicate'");
    expect(ts.isGetAccessorDeclaration(title)).toBe(true);
    expect(propertyNamed(item, 'missing')).toBeUndefined();
    expect(lineOf(source, name)).toBe(2);
    expect(source.fileName).toBe('items.ts');
  });

  it('visit traverses the root and nested nodes in source order', () => {
    const source = parseSource('const item = { name: nested };');
    const nodes: ts.Node[] = [];
    const identifiers: string[] = [];

    visit(source, (node) => {
      nodes.push(node);
      if (ts.isIdentifier(node)) {
        identifiers.push(node.text);
      }
    });

    expect(nodes[0]).toBe(source);
    expect(identifiers).toEqual(['item', 'name', 'nested']);
  });

  it('scan roots and file parsing resolve repository source', () => {
    const file = join(SRC_ROOT, 'tools/index.ts');

    expect(SRC_ROOT).toBe(join(REPO_ROOT, 'src'));
    expect(toRepoPath(file)).toBe('src/tools/index.ts');
    expect(parseFile(file).fileName).toBe(file);
    expect(parseFile(file).statements.length).toBeGreaterThan(0);
  });

  it('walkTs excludes declaration files and playground and story directories', () => {
    const files = walkTs(SRC_ROOT).map(toRepoPath);

    expect(files).toContain('src/tools/index.ts');
    expect(files.every((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))).toBe(true);
    expect(files.some((file) => /\/(playground|stories)\//.test(file))).toBe(false);
  });

  it('insert: one id per toolbox entry', () => {
    const registry = {
      solo: { toolbox: { title: 'Solo' } },
      named: { toolbox: { title: 'Named', name: 'named' } },
      alternate: { toolbox: { title: 'Alternate', name: 'variant' } },
      multi: { toolbox: [{ title: 'A', name: 'a' }, { title: 'B', name: 'b' }] },
      hidden: { toolbox: undefined },
      disabled: { toolbox: false },
    };

    expect(ids(insertIds(registry))).toEqual([
      'insert:alternate/variant',
      'insert:multi/a',
      'insert:multi/b',
      'insert:named',
      'insert:solo',
    ]);
    expect(insertIds({ solo: registry.solo })).toEqual([
      { id: 'insert:solo', file: 'src/tools/index.ts', line: 0 },
    ]);
  });

  it('insert: reads class getters and ignores absent or invalid toolboxes', () => {
    class FixtureTool {
      public static get toolbox(): { name: string }[] {
        return [{ name: 'first' }, { name: 'second' }];
      }
    }

    expect(ids(insertIds({
      fixture: FixtureTool,
      absent: {},
      nullTool: null,
      primitiveTool: 'not a tool',
      nullBox: { toolbox: null },
      empty: { toolbox: [] },
    }))).toEqual(['insert:fixture/first', 'insert:fixture/second']);
  });

  it('insert: the registry covers every default block tool plus page', () => {
    expect(Object.keys(BLOCK_TOOL_CLASSES).sort()).toEqual([...Object.keys(defaultBlockTools), 'page'].sort());
  });

  it('insert: enumerates real toolbox entries including the host-registered page', () => {
    const capabilities = enumerateInsert();

    expect(ids(capabilities)).toContain('insert:page/page');
    expect(ids(capabilities)).toContain('insert:page/databaseFullPage');
    expect(ids(capabilities)).toContain('insert:table');
    expect(ids(capabilities)).toContain('insert:column_list/column_list-2');
    expect(capabilities).toEqual(insertIds(BLOCK_TOOL_CLASSES));
  }, SCAN_TIMEOUT_MS);

  it('format: one id per default inline tool', () => {
    expect(ids(formatIds())).toEqual(Object.keys(defaultInlineTools).map((key) => `format:${key}`).sort());
    expect(ids(formatIds())).toContain('format:bold');
    expect(formatIds()).toHaveLength(10);
  });

  it('tune: reads internal tunes from the tools module', () => {
    const source = parseSource(`
      class Tools {
        private get internalTools() {
          return {
            stub: { class: toToolConstructable(Stub), isInternal: true },
            delete: { class: toToolConstructable(DeleteTune), isInternal: true },
            copyLink: { class: toToolConstructable(CopyLinkTune), isInternal: true },
            convertTo: { class: toToolConstructable(ConvertInlineTool), isInternal: true },
          };
        }
      }
    `);

    expect(tuneIdsFromToolsModule(source, 'src/components/modules/tools.ts')).toEqual([
      { id: 'tune:delete', file: 'src/components/modules/tools.ts', line: 6 },
      { id: 'tune:copyLink', file: 'src/components/modules/tools.ts', line: 7 },
    ]);
  });

  it('tune: ignores unrelated accessors and class expressions that are not tune references', () => {
    const source = parseSource(`
      class Tools {
        get unrelated() { return { outside: { class: OutsideTune } }; }
        get internalTools() {
          return {
            direct: { class: DirectTune },
            'quoted-key': { class: toToolConstructable(QuotedTune) },
            dynamic: { class: factory(tool) },
            callback: { class: () => FakeTune },
            spread: { ...settings },
          };
        }
      }
    `);

    expect(ids(tuneIdsFromToolsModule(source, 'fixture.ts'))).toEqual(['tune:direct', 'tune:quoted-key']);
  });

  it('tune: reads named block settings items', () => {
    const source = parseSource(`
      const items = [{ name: 'duplicate', onActivate: () => {} }, { title: 'no name', onActivate: () => {} }];
    `);

    expect(tuneIdsFromBlockSettings(source, 'src/components/modules/toolbar/blockSettings.ts')).toEqual([
      { id: 'tune:duplicate', file: 'src/components/modules/toolbar/blockSettings.ts', line: 2 },
    ]);
  });

  it('tune: ignores dynamic and shorthand block settings names', () => {
    const source = parseSource(`
      const items = [
        { name },
        { name: dynamicName, onActivate: () => {} },
        { ...settings, title: 'no name' },
        { name: 'footer' },
      ];
    `);

    expect(ids(tuneIdsFromBlockSettings(source, 'fixture.ts'))).toEqual(['tune:footer']);
  });

  it('tune: enumerates the real tools module and block settings source', () => {
    const capabilities = enumerateTunes();

    expect(ids(capabilities)).toContain('tune:copyLink');
    expect(ids(capabilities)).toContain('tune:duplicate');
    expect(capabilities.every((capability) => capability.line > 0)).toBe(true);
    expect([...new Set(capabilities.map((capability) => capability.file))].sort()).toEqual([
      'src/components/modules/toolbar/blockSettings.ts',
      'src/components/modules/tools.ts',
    ]);
  }, SCAN_TIMEOUT_MS);
});

describe('menu enumerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps a file to its tool directory', () => {
    expect(toolOf('src/tools/table/table-row-col-popover.ts')).toBe('table');
    expect(toolOf('src/tools/link/bookmark/index.ts')).toBe('bookmark');
    expect(toolOf('src/tools/column-drop.ts')).toBe('column-drop');
    expect(toolOf('src/shared/database/types.ts')).toBe('database');
  });

  it('finds named, templated, conditional, unnamed and spread items (mutation check)', () => {
    const source = parseSource(`
      const a = { name: 'image-caption', onActivate: () => {} };
      const b = { name: \`image-alignment-\${x}\`, onActivate: () => {} };
      const c = { name: type === 'row' ? 'table-clear-row' : 'table-clear-column', onActivate: () => {} };
      const d = { title: 'unnamed', onActivate: () => {} };
      const e = { ...button, onActivate: () => {} };
      const f = { name: 'not-a-menu-item' };
    `);
    const scan = scanMenus(source, 'src/tools/image/index.ts');

    expect(ids(scan.capabilities)).toEqual([
      'menu:image/image-alignment-*',
      'menu:image/image-caption',
      'menu:image/table-clear-column',
      'menu:image/table-clear-row',
    ]);
    expect(scan.unnamed).toEqual(['src/tools/image/index.ts:5']);
  });

  it('gives a non-static name a file-scoped wildcard id', () => {
    const scan = scanMenus(parseSource(`const a = { name: id, onActivate: () => {} };`), 'src/tools/code/language-picker.ts');

    expect(ids(scan.capabilities)).toEqual(['menu:code/*@src/tools/code/language-picker.ts']);
  });
});

describe('action, shortcut, key, typing and drag enumerators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('action-union: each `type` member of an exported *Action union (mutation check)', () => {
    const source = parseSource(`
      export type RowColAction = | { type: 'insert-row-above'; index: number } | { type: 'move-row'; from: number };
      type PrivateAction = { type: 'nope' };
      export type NotAnUnion = { type: 'nope' };
    `);

    expect(ids(actionUnionIds(source, 'src/tools/table/table-row-col-controls.ts'))).toEqual([
      'action:table/insert-row-above',
      'action:table/move-row',
    ]);
  });

  it('action-union: also walks the database types shared with the server runtime', () => {
    const found = enumerateActionUnions().filter((c) => c.id === 'action:database/sendSlack');

    expect(found.map((c) => c.file)).toEqual(['src/shared/database/types.ts']);
  }, SCAN_TIMEOUT_MS);

  it('shortcut: literal, constant and dynamic names (mutation check)', () => {
    const source = parseSource(`
      Shortcuts.add({ name: 'CMD+A', handler });
      Shortcuts.add({ name: COLLAPSE_ALL, handler });
      Shortcuts.add({ name: shortcut, handler });
      Other.add({ name: 'CMD+B' });
      new Shortcut({ name: OPEN_ALL, on: document, callback });
      new Other({ name: 'CMD+E' });
    `);

    expect(ids(shortcutIds(source, 'src/x/y.ts'))).toEqual([
      'shortcut:x/y.ts/<dynamic>',
      'shortcut:x/y.ts/CMD+A',
      'shortcut:x/y.ts/COLLAPSE_ALL',
      'shortcut:x/y.ts/OPEN_ALL',
    ]);
    expect(ids(shortcutIds(parseSource('new Shortcut({ name: OPEN_ALL });'), 'src/components/utils/shortcuts.ts'))).toEqual([]);
  });

  it('key: case keyCodes.X labels and the slash check (mutation check)', () => {
    const source = parseSource(`
      switch (code) { case keyCodes.ENTER: break; case keyCodes.TAB: break; case 3: break; }
      if (event.key === '/') {}
    `);

    expect(ids(keyIds(source, 'src/components/modules/blockEvents/index.ts'))).toEqual(['key:/', 'key:ENTER', 'key:TAB']);
  });

  it('typing: handle*Shortcut and handle*Markdown methods (mutation check)', () => {
    const source = parseSource(`
      class M { private handleListShortcut() {} private handleLinkMarkdown() {} private handleOther() {} }
    `);

    expect(ids(typingHandlerIds(source, 'src/m.ts'))).toEqual(['typing:handleLinkMarkdown', 'typing:handleListShortcut']);
  });

  it('drag: members of DropTarget.edge only (mutation check + near miss)', () => {
    const source = parseSource(`
      export interface DropTarget { edge: 'top' | 'bottom' | 'left'; depth: number }
      export interface OtherTarget { edge: 'inside' | 'outside' }
    `);

    expect(ids(dragIds(source, 'src/d.ts'))).toEqual(['drag:bottom', 'drag:left', 'drag:top']);
  });

  it('typing: only *Trigger.ts composer files (mutation check + near miss)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'composers-'));

    writeFileSync(join(dir, 'slashTrigger.ts'), '');
    writeFileSync(join(dir, 'keyboardNavigation.ts'), '');

    expect(ids(triggerFileIds(dir))).toEqual(['typing:slashTrigger']);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('api and ui-file enumerators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('api: methods and function properties of the Blocks interface only (mutation check)', () => {
    const source = parseSource(`
      export interface Blocks { insert(type: string): void; insert(type: string, x: number): void; render: (d: unknown) => Promise<void>; count: number }
      export interface Other { nope(): void }
    `);

    expect(ids(apiIds(source, 'types/api/blocks.d.ts'))).toEqual(['api:blocks.insert', 'api:blocks.render']);
  });

  it('ui-file: a file with a click/pointerdown/mousedown/keydown listener (mutation check)', () => {
    expect(ids(uiFileIds(parseSource(`el.addEventListener('pointerdown', fn);`), 'src/tools/a.ts'))).toEqual(['ui-file:src/tools/a.ts']);
    expect(uiFileIds(parseSource(`el.addEventListener('focus', fn);`), 'src/tools/b.ts')).toEqual([]);
  });

  it('ui-file: change and input listeners count too (mutation check)', () => {
    expect(ids(uiFileIds(parseSource(`input.addEventListener('change', fn);`), 'src/tools/a.ts'))).toEqual(['ui-file:src/tools/a.ts']);
    expect(ids(uiFileIds(parseSource(`input.addEventListener('input', fn);`), 'src/tools/b.ts'))).toEqual(['ui-file:src/tools/b.ts']);
  });

  it('ui-file: a handler passed to a control builder counts (mutation check + near misses)', () => {
    const at = (code: string): number[] => uiFileIds(parseSource(code), 'src/tools/a.ts').map((c) => c.line);

    expect(at(`\nrow({ label, onClick: () => run() });`)).toEqual([2]);
    expect(at(`field({ onInput(value) { save(value); } });`)).toEqual([1]);
    expect(at(`toggle({ onToggle: async (next) => save(next) });`)).toEqual([1]);
    // A type, a parameter, a menu item (scanMenus owns it), a passed-through reference and an internal callback are not handlers.
    expect(at(`animate({ onSettle: () => done() });`)).toEqual([]);
    expect(at(`interface Host { onChange: () => void; }`)).toEqual([]);
    expect(at(`const f = (onChange: (v: string) => void) => onChange('x');`)).toEqual([]);
    expect(at(`const item = { name: 'x', onActivate: () => {} };`)).toEqual([]);
    expect(at(`build({ onClick: options.onClick });`)).toEqual([]);
  });
});

describe('color enumerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the mode keys of a createColorPicker call', () => {
    const source = parseSource(`const h = createColorPicker({ i18n, modes: [{ key: 'textColor' }, { key: 'backgroundColor' }] });`);

    expect(colorPickerModes(source)).toEqual(['textColor', 'backgroundColor']);
  });

  it('a block colour menu and a direct colour picker in a tool file (mutation check + near miss)', () => {
    const source = parseSource(`
      const tunes = buildBlockColorTunes({ data, i18n, onPick });
      const picker = createColorPicker({ modes: [{ key: 'color' }, { key: 'background-color' }] });
      const other = createSwatchRow({ modes: [{ key: 'nope' }] });
    `);

    expect(ids(colorIds(source, 'src/tools/callout/index.ts', ['textColor', 'backgroundColor']))).toEqual([
      'color:callout/background-color',
      'color:callout/backgroundColor',
      'color:callout/color',
      'color:callout/textColor',
    ]);
    expect(colorIds(parseSource('const x = 1;'), 'src/tools/quote/index.ts', ['textColor'])).toEqual([]);
  });

  it('slash colour commands: one id per axis of getBlockColorToolboxEntries (mutation check + near miss)', () => {
    const source = parseSource(`
      export const getBlockColorToolboxEntries = (i18n) => {
        const axes = [{ field: 'textColor', mode: 'text' }, { field: 'backgroundColor', mode: 'bg' }];
        return axes;
      };
      const unrelated = [{ field: 'nope' }];
    `);

    expect(ids(slashColorIds(source, 'src/components/shared/block-color.ts'))).toEqual([
      'color:slash/backgroundColor',
      'color:slash/textColor',
    ]);
  });
});

describe('paste enumerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('each class that extends BasePasteHandler (mutation check + near miss)', () => {
    const source = parseSource(`
      export class HtmlHandler extends BasePasteHandler implements PasteHandler {}
      export class Helper extends Other {}
      export abstract class BasePasteHandler {}
    `);

    expect(ids(pasteHandlerIds(source, 'src/components/modules/paste/handlers/html-handler.ts'))).toEqual(['paste:handler/HtmlHandler']);
  });

  it('each preprocessor the pasted-HTML chain imports (mutation check + near miss)', () => {
    const source = parseSource(`
      import { preprocessNotionHtml } from './notion-preprocessor';
      import { recoverGfmToggles } from './gfm-toggle-recovery';
      import { protectPastedCellBlocks } from '../../../tools/table/table-cell-paste';
      import type { Options } from './types';
    `);

    expect(ids(pastePreprocessorIds(source, 'src/components/modules/paste/preprocess-pasted-html.ts'))).toEqual([
      'paste:html/gfm-toggle-recovery',
      'paste:html/notion-preprocessor',
      'paste:html/table-cell-paste',
    ]);
  });

  it('each paste-as menu choice (mutation check + near miss)', () => {
    const source = parseSource(`
      export type PasteMenuActionType = 'embed' | 'bookmark' | 'plain';
      export type Other = 'nope';
    `);

    expect(ids(pasteMenuIds(source, 'src/tools/link/paste-menu/options.ts'))).toEqual([
      'paste:menu/bookmark',
      'paste:menu/embed',
      'paste:menu/plain',
    ]);
  });
});

describe('feature anchors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a hand anchor whose export is gone is reported (mutation check)', () => {
    const anchors = {
      'feature:database/button-press': 'src/shared/database/button-actions.ts#runButtonActions',
      'feature:database/gone': 'src/shared/database/button-actions.ts#pressEverything',
      'feature:database/no-file': 'src/tools/database/no-such-file.ts#x',
    };

    expect(featureAnchorProblems(anchors)).toEqual([
      'feature:database/gone: src/shared/database/button-actions.ts exports no "pressEverything"',
      'feature:database/no-file: src/tools/database/no-such-file.ts does not exist',
    ]);
  });
});
