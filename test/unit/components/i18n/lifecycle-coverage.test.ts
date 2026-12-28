import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { AGENT_SKILLS } from '../../../../src/shared/skills';

type LifecycleCategory =
  | 'executable-literal'
  | 'finite-dynamic'
  | 'registered-namespace-compatible'
  | 'catalog-only';

const SRC_DIR = resolve(__dirname, '../../../../src');
const ENGLISH_PATH = join(SRC_DIR, 'components/i18n/locales/en.json');
const CATALOG_ONLY_KEYS = new Set([
  'blockSettings.convertWithChildrenWarning',
  'tools.columns.turnInto',
  // emoji.nothingFound moved executable-literal -> catalog-only: the inline
  // ":" trigger's empty state now renders through EmojiPicker's own
  // NO_EMOJIS_FOUND_KEY (tools.callout.noEmojisFound), the same message the
  // Callout picker already used, instead of a second string of its own. Kept
  // in the catalog rather than deleted from all locales — same rationale as
  // tools.bookmark.error above.
  'emoji.nothingFound',
  // The heading block menu lost its "Heading" label with the level buttons.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'toolNames.heading',
  // The code language picker lost its Suggested section to family groups.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.code.suggested',
  // The timeline's end picker lost its None choice to the Separate start and end dates switch.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.database.timelineEndNone',
  // The board lost its Hidden groups button; Settings › Group un-hides groups.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.database.hiddenGroups',
  // The board's Layout page says "Fit media", as the gallery does.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.database.galleryFitImage',
  // The timeline's "Separate end date" row became Start date and End date.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.database.timelineEndBy',
  // The row menu footer reads "Last edited" over the person, and "1 word, 5 characters" from plurals.
  // Kept for public BlokMessageKey compatibility: they shipped in 2.1.0.
  'tools.database.rowLastEditedBy',
  'tools.database.rowWordCount',
  // The read-only video menu says "Copy link" now.
  // Kept for public BlokMessageKey compatibility: it shipped in 2.1.0.
  'tools.video.ctxCopyUrl',
]);

const sourceFiles = (directory: string): string[] => {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) return sourceFiles(path);
    if (!entry.isFile() || entry.name.endsWith('.d.ts')) return [];

    return /\.(?:ts|tsx|js|mjs)$/u.test(entry.name) ? [path] : [];
  }).sort();
};

const unwrap = (node: ts.Expression | undefined): ts.Expression | undefined => {
  let current = node;

  while (
    current !== undefined &&
    (ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isParenthesizedExpression(current))
  ) {
    current = current.expression;
  }

  return current;
};

const literalText = (node: ts.Node | undefined): string | undefined => {
  return node !== undefined &&
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;
};

const named = (node: ts.PropertyName, expected: string): boolean => {
  return (ts.isIdentifier(node) || ts.isStringLiteral(node)) && node.text === expected;
};

const parseSource = (path: string): ts.SourceFile => {
  const source = readFileSync(path, 'utf-8');
  let kind = ts.ScriptKind.TS;

  if (path.endsWith('.tsx')) {
    kind = ts.ScriptKind.TSX;
  } else if (path.endsWith('.js') || path.endsWith('.mjs')) {
    kind = ts.ScriptKind.JS;
  }

  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
};

const deriveLifecycle = (): {
  lifecycle: Map<string, LifecycleCategory>;
  directLiteralCalls: Set<string>;
} => {
  const english = JSON.parse(readFileSync(ENGLISH_PATH, 'utf-8')) as Record<string, string>;
  const catalog = new Set(Object.keys(english));
  const literal = new Set<string>();
  const dynamic = new Set<string>();
  const directLiteralCalls = new Set<string>();
  const parsed = new Map<string, ts.SourceFile>();
  const files = sourceFiles(SRC_DIR);
  const addDynamic = (key: string): void => {
    if (catalog.has(key)) dynamic.add(key);
  };
  const addSearchTerms = (elements: ts.NodeArray<ts.Expression>): void => {
    for (const element of elements) {
      const suffix = literalText(element);

      if (suffix !== undefined) addDynamic(`searchTerms.${suffix}`);
    }
  };

  for (const path of files) {
    const sourceFile = parseSource(path);
    const relative = path.slice(SRC_DIR.length + 1).replaceAll('\\', '/');
    const toolHelperNames = new Set(
      sourceFile.statements.flatMap((statement) => {
        if (
          !ts.isImportDeclaration(statement) ||
          !ts.isStringLiteral(statement.moduleSpecifier) ||
          !statement.moduleSpecifier.text.endsWith('/i18n') ||
          statement.importClause?.namedBindings === undefined ||
          !ts.isNamedImports(statement.importClause.namedBindings)
        ) {
          return [];
        }

        return statement.importClause.namedBindings.elements.flatMap(specifier =>
          (specifier.propertyName ?? specifier.name).text === 'tr'
            ? [specifier.name.text]
            : []
        );
      })
    );

    parsed.set(relative, sourceFile);

    const visit = (node: ts.Node): void => {
      const value = literalText(node);

      if (value !== undefined && catalog.has(value)) literal.add(value);

      if (ts.isCallExpression(node)) {
        const isMethodCall =
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 't';
        const isToolHelperCall =
          ts.isIdentifier(node.expression) &&
          toolHelperNames.has(node.expression.text);
        let argument: ts.Expression | undefined;

        if (isMethodCall) {
          argument = node.arguments[0];
        } else if (isToolHelperCall) {
          argument = node.arguments[1];
        }
        const directKey = literalText(argument === undefined ? undefined : unwrap(argument));

        if (directKey !== undefined && catalog.has(directKey)) {
          directLiteralCalls.add(directKey);
        }
      }

      if (
        (ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) &&
        named(node.name, 'titleKey') &&
        node.initializer !== undefined
      ) {
        const titleKey = literalText(unwrap(node.initializer));

        if (titleKey !== undefined) {
          addDynamic(titleKey.includes('.') ? titleKey : `toolNames.${titleKey}`);
        }
      }

      if (
        ts.isPropertyAssignment(node) &&
        named(node.name, 'searchTermKeys') &&
        ts.isArrayLiteralExpression(node.initializer)
      ) {
        addSearchTerms(node.initializer.elements);
      }

      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'i18nLabel'
      ) {
        const suffix = literalText(node.arguments[0]);

        if (suffix !== undefined && relative.startsWith('tools/audio/')) {
          addDynamic(`tools.audio.${suffix}`);
        }
        if (suffix !== undefined && relative.startsWith('tools/video/')) {
          addDynamic(`tools.video.${suffix}`);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }

  for (const color of ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']) {
    addDynamic(`tools.colorPicker.color.${color}`);
  }
  for (const count of [2, 3, 4, 5]) addDynamic(`tools.columns.col${count}`);
  for (const level of [1, 2, 3, 4, 5, 6]) addDynamic(`tools.header.toggleHeading${level}`);
  for (const level of [1, 2, 3, 4, 5, 6]) addDynamic(`toolbox.preview.heading${level}`);
  // The Ask AI bar's thinking menu reads assistant.thinking.<level>.
  for (const level of ['off', 'low', 'medium', 'high', 'xhigh', 'max']) addDynamic(`assistant.thinking.${level}`);
  // Ask AI's action chips read assistant.action.<skill id> (actions.ts).
  for (const skill of AGENT_SKILLS) addDynamic(`assistant.action.${skill.id}`);
  addDynamic('tools.image.errorRetry');
  addDynamic('tools.image.errorReplace');
  // The tab block has no toolbox entry. Its name is read as toolNames.<block.name>
  // by translateToolName (blockSelection.ts, inline-tool-convert.ts).
  addDynamic('toolNames.tab');
  // The database block's toolbox entries no longer use it (research/28 renamed them), but
  // its name is still read as toolNames.database the same way.
  addDynamic('toolNames.database');
  // The page picker calls tools.page.moreResults with a count; the plural rule adds the suffix.
  for (const category of ['one', 'other']) addDynamic(`tools.page.moreResults_${category}`);
  // The breadcrumb's page menus call tools.breadcrumb.more with a count.
  for (const category of ['one', 'other']) addDynamic(`tools.breadcrumb.more_${category}`);
  // A multi-block Turn into calls a11y.blocksConvertedTo with a count.
  for (const category of ['one', 'other']) addDynamic(`a11y.blocksConvertedTo_${category}`);
  // Deleting selected blocks calls a11y.blocksDeleted with a count.
  for (const category of ['one', 'other']) addDynamic(`a11y.blocksDeleted_${category}`);

  for (const key of literal) dynamic.delete(key);

  const registeredNamespaces = new Set<string>();
  const registryFile = parsed.get('tools/index.ts');

  if (registryFile === undefined) throw new Error('missing default tool registry');

  const findRegistry = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'defaultBlockTools'
    ) {
      const registry = unwrap(node.initializer);

      if (registry === undefined || !ts.isObjectLiteralExpression(registry)) {
        throw new Error('defaultBlockTools must remain an object literal');
      }

      const namespaceNames = registry.properties.flatMap((property) => {
        if (!('name' in property) || property.name === undefined) return [];

        return ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)
          ? [property.name.text]
          : [];
      });

      namespaceNames.forEach(name => registeredNamespaces.add(name));
    }

    ts.forEachChild(node, findRegistry);
  };

  findRegistry(registryFile);

  const result = new Map<string, LifecycleCategory>();

  for (const key of catalog) {
    if (literal.has(key)) {
      result.set(key, 'executable-literal');
    } else if (dynamic.has(key)) {
      result.set(key, 'finite-dynamic');
    } else if (CATALOG_ONLY_KEYS.has(key)) {
      result.set(key, 'catalog-only');
    } else if (key.startsWith('tools.') && registeredNamespaces.has(key.split('.')[1] ?? '')) {
      result.set(key, 'registered-namespace-compatible');
    } else {
      throw new Error(`unclassified English catalog key: ${key}`);
    }
  }

  return { lifecycle: result, directLiteralCalls };
};

let cachedLifecycle: ReturnType<typeof deriveLifecycle> | undefined;
const getLifecycle = (): ReturnType<typeof deriveLifecycle> => {
  cachedLifecycle ??= deriveLifecycle();

  return cachedLifecycle;
};

describe('current English catalog lifecycle coverage', () => {
  it('rebuilds a disjoint 2318 + 139 + 627 + 12 closure for all 3096 keys', () => {
    const { lifecycle } = getLifecycle();
    const counts = Object.fromEntries(
      ([
        'executable-literal',
        'finite-dynamic',
        'registered-namespace-compatible',
        'catalog-only',
      ] as const).map(category => [
        category,
        [...lifecycle.values()].filter(value => value === category).length,
      ])
    );

    expect(lifecycle.size).toBe(3096);
    expect(counts).toEqual({
      // tools.callout.editIcon moved finite-dynamic -> executable-literal when
      // the callout emoji button stopped being named by the emoji glyph and
      // started composing its label from that key at a literal call site.
      // tools.bookmark.error moved executable-literal -> registered-namespace-
      // compatible when a failed preview stopped rendering an error state. The
      // key still ships to every locale: dropping it would rewrite all 69
      // dictionaries and invalidate each sha256 digest recorded in the
      // translation audit ledger.
      // tools.header.toggleHeading moved registered-namespace-compatible ->
      // executable-literal when the convert menu started labelling its
      // toggle-heading group from that key at a literal call site.
      // emoji.search moved catalog-only -> executable-literal once the inline
      // emoji trigger composer called I18n.t('emoji.search') at a literal
      // call site (aria-label for the combobox host). emoji.nothingFound
      // made the same move and then moved BACK to catalog-only: the inline
      // trigger's menu is now the real EmojiPicker (Task 6b), whose own
      // empty state already renders through NO_EMOJIS_FOUND_KEY
      // (tools.callout.noEmojisFound) — see CATALOG_ONLY_KEYS above.
      // +7: the darkroom's local reset keys (tools.image.reset*) are called by literal.
      // +1: tools.code.filename. +1: tools.code.suggested.
      // +18: image markup keys called by literal. +7: the markup swatches name
      // their colours with tools.colorPicker.color.* at a literal call site.
      // +4: the page block calls tools.page.* and toolbox.preview.page by literal.
      // +1: tools.image.markupShapes names the shape picker by literal.
      // +1: tools.image.filterStrength names the strength slider by literal.
      // +8: the filter family tabs and their row name are listed by literal.
      // find.options labels the find bar's options button by literal.
      // +1: a11y.loadingContent names the loading skeleton's status by literal.
      // +12: the darkroom's keyboard shortcut sheet lists its rows by literal.
      // +9: that sheet also names markup tools by literal (see below).
      // +2: the table grips name their merge-lock tooltips by literal.
      // The video context menu calls ctxCopyUrlAtTime and ctxStats by literal.
      // -2: imageFailure.failedMany/restoredMany left the catalog.
      // +5: the page menu keys (blockSettings.copyPageLink/moveToTrash,
      // tools.page.editIcon/rename/openInSidePeek) are called by literal.
      // +3: the table-of-contents block calls its toolNames, tools and
      // toolbox.preview keys by literal.
      // +2: the find bar names why a replace button is disabled by literal.
      // +2: the page title header calls title.placeholder and title.ariaLabel by literal.
      // +2: the page icon calls title.addIcon and title.changeIcon by literal.
      // +21: the database cell editors (tools.database.cellEmpty, select*, option*, date*) call their keys by literal.
      // +1: the database names a new table view with tools.database.viewTypeTable.
      // +61: the database table view calls its tools.database.table*, calc* and viewTypeTableDescription keys by literal.
      // +47: the database property system (type names, person, files, property menu rows, status group names) calls its keys by literal.
      // +11: the database sort prompt (tools.database.removeSorting*) and group menu (group*, hiddenGroups) call their keys by literal.
      // +37: the database view settings call their filterOperator.isWithin/isRelativeToToday, filterDate*, sort*, group* and filterMe keys by literal.
      // +29: the gallery and calendar views call their tools.database.gallery*, calendar* and viewType* keys by literal.
      // +23: the timeline view calls its tools.database.timeline* and viewTypeTimeline* keys by literal.
      // +1: the calendar's "No date (N)" button calls tools.database.calendarNoDate by literal.
      // +21: relation, rollup and formula call their type names, relation*, rollup* and formula* keys by literal.
      // +14: the row page drawer calls its 13 new keys (peek*, icon, cover, properties, rowBodyEmpty) and
      // tools.database.settingsOpenPagesIn by literal.
      // +22: the chart, feed and CSV actions and the CSV paste offer call their tools.database.chart*, csv* and viewType* keys by literal.
      // +29 / +35: Phase 6 (buttons, templates, sub-items, dependencies, linked views) keys, by literal
      // or composed from a short name in a registered namespace.
      // +30: the row page layout builder calls its tools.database.layout* keys by literal.
      // +18: Tier 3 (D6) calls its place, verification, form, map, dashboard and comment keys by literal.
      // +14: the peek's hidden properties fold, "Default for", tab "Display as", 99+, the row menu
      // (Move to, search, last edited) and Edit property options call their keys by literal.
      // +4: the layout builder's Customize page layout, pin arrows and Property icons call their keys by literal.
      // +3: the agent turn summary (agent.changedOneBlock/changedBlocks) and the
      // agent presence label (presence.agentFor) are called by literal.
      // +2: the layout builder's discard question (layoutDiscardTitle, layoutDiscard) calls its keys by literal.
      // +1: the row menu footer calls tools.database.rowWordCount by literal.
      // +7: the form question menu calls its tools.database.formShowOptions* and formSelection* keys by literal.
      // +1 / -1: the full-window layout builder calls tools.database.layoutMoreSaveOptions by literal;
      // tools.database.layoutCustomizing lost its caller with the old builder bar (see below).
      // +7 / -1: the AI Autofill cell button, header ••• menu and Notion trigger choices call their
      // tools.database.aiAutofill* keys by literal; tools.database.aiAutofillTriggerOn lost its caller (see below).
      // +1: the comment badge calls tools.database.openComments by literal.
      // +4: the builder's Preview switch, its search and empty line, and the New page placeholder call their keys by literal.
      // +6: the builder's Page settings column calls its Structure, Options, Full width and Database templates keys and hints by literal.
      // +10 / -2: the builder's module cards and Heading menu call their keys by literal;
      // tools.database.layoutPin and layoutUnpin left with the per-property pin items.
      // +5 / -4 / -2: the Property group eye and "N more properties" toggles call their keys by literal;
      // hiddenProperties, hideHiddenProperties and layoutGroupIn* left with the old toggle and Page settings choice;
      // tools.database.searchLabel and searchPlaceholder moved to registered-namespace (see below).
      // +5: the builder's Add page module button, its add menu rows and the sidebar toggle call their keys by literal.
      // +3 / -1: the section menu's Rename, Done and delete hint call their keys by literal;
      // tools.database.layoutItemOptions left with the per-property ⋯ menu.
      // +3: the builder's Reset confirm calls its title, body and button keys by literal.
      // +15: the assistant bar calls its assistant.* keys by literal.
      // +3: the empty row page's template prompt calls rowBodyEmptyOr, rowBodyCreateTemplate and rowBodyPickTemplate by literal.
      // +2: its picker also calls tools.database.templateNew and templateUntitled by literal (see below).
      // +3: the details panel's Hide details, Close panel and Page info call their keys by literal.
      // +9: the Tabbed tab bar's Add tab, data source picker, view name and delete view keys are called by literal.
      // +1: tools.database.settingsTitle titles the tab menu by literal (see below).
      // +3: the AI Autofill page content switch, its value and the property-trigger heading call their keys by literal.
      // +10: the Tabbed layout's related tabs, View of / Add new relation form, Duplicate view and the "This page" filter value call their keys by literal.
      // +1: the row page view tab menu calls tools.database.layoutCopyLinkToView by literal.
      // +3: the view overflow list calls searchViews, newView and settingsDragToReorder by literal.
      // +1: the gallery card rename calls tools.database.cardNamePlaceholder by literal.
      // +2: the table's url, email and phone pill calls tools.database.cellCopy and cellCopied by literal.
      // +2: the thinking picker calls assistant.thinking and assistant.thinkingCurrent by literal.
      // +4: the row page's backlinks count, its zero form and "Linked to this page" call their keys by literal.
      // +25: the button editor's Notion actions, confirmation, variables, recipients and header warning call their tools.database.button* keys by literal.
      // +2: it also calls tools.database.automationPageAdded and filterValue by literal (see below).
      // +4: the date picker's Remind row, its None, the alarm label and the property's Notifications row, by literal.
      // +29: the form's Select type panel, question type labels, page picker, file limit and Share panel call their tools.database.form* keys by literal.
      // +3: the feed card's Add reaction, React and "reacted with" hint call their keys by literal.
      // +12: the built-in comments thread, composer and row page section call their tools.database.comment* keys by literal.
      // +2: the feed card's comment summary row calls tools.database.feedCommentReplyOne/feedCommentReplies by literal.
      // +2: the comment composer's Mention button and its menu's People label call tools.database.commentMention* by literal.
      // +1: Attach file's chip remove button calls tools.database.filterRemove by literal (it left registered-namespace).
      // +2: the page block's creating title and Draft badge call tools.page.creating/draft by literal.
      // +1: the row menu's "Page" heading calls tools.database.rowMenuPage by literal.
      // +2: the row menu's Layout and Property visibility call tools.database.settingsLayout and
      // settingsPropertyVisibility by literal (they left registered-namespace-compatible).
      // +5: the map's "No place (N)" chip, Add pin button (label, on/off names) and the Place editor's
      // "Open in Google Maps" call their tools.database.* keys by literal.
      // +1: the Place editor's name chip × calls tools.database.placeClear by literal.
      // +6: the linked view's source panel calls its eight tools.database.linked* keys by literal;
      // the old inline picker's linkedPickSource and linkedNoSources are gone.
      // +5 / -1: the Ask AI status line calls its five assistant.status.* keys by literal; assistant.working is gone.
      // +19: the Ask AI status line names the block being written, by literal key in step-status.ts.
      // +1: the form question chip calls tools.database.formEditQuestion by literal.
      // -2 / +1: the feed summary's plural keys left (see below); the number range bucket calls
      // tools.database.groupRangeBucket by literal.
      // +2: the gallery's Moved to Trash toast calls its two keys by literal.
      // +1: the board 99+ switch's hint calls tools.database.calcShowLargeCountsHint by literal.
      // +1: the favorited row page star's hint calls tools.database.peekUnfavoriteHint by literal.
      // +1: the number range "Out of range" group calls tools.database.groupOutOfRange by literal.
      // +4: the date picker's Now button and time zone search, current and select labels by literal.
      // +4: the form's anonymous pill, Anonymous name and thank-you buttons call their keys by literal.
      // +1: the New data source row calls tools.database.newDataSource by literal.
      // +6: the named-source row and the last-view question call their keys by literal.
      // +1: the New database AI prompt box calls tools.database.aiSetupPlaceholder by literal.
      // +60: the Suggested database templates (names, chips, views, options, sample rows) call their keys by literal.
      // +13: the CSV import dialog calls its keys by literal.
      // +1: the Priority and Effort level "Medium" options got a key each.
      // +1: toolNames.mapView, which also names the Map view entry's first view.
      // +1: the paragraph's AI placeholder calls tools.paragraph.placeholderAi by literal.
      // +24: research/28's "/" Database entries: their toolNames.* labels, toolbox.preview.* hints and
      // tools.database.seed* names are called by literal.
      // +4: the template "Undo … database" rows and the "New task" / "New project" templates.
      // +2: "Learn about reminders" and "Learn about imports" call their keys by literal.
      // +1: the property menu's (i) calls tools.database.addPropertyDescription by literal.
      // +1: and tools.database.editPropertyDescription once a description exists.
      // +14: the Relative date format's "Last <weekday>" / "Next <weekday>" keys by literal.
      // +2: the CSV dialog's "Use first row as headers" switch and "New table" preview title.
      // -1: tools.database.dateFormat.full left for registered-namespace-compatible: the CSV type
      // label now builds its date-format key from the picked format.
      // +62: the "More templates" gallery and its four templates (60 new keys; net 2 moved over from registered-namespace-compatible).
      // +2: the side peek resize hint calls tools.database.peekResizeHint and peekResizeHintAction by literal.
      // +1: the Ask AI bar's Continue button calls assistant.continue by literal.
      // +1: the CSV merge dialog's "Import Location".
      // +77: Campaign Management, Content Calendar and Goals Tracker's Quarter and Progress (research/31 §7, §8).
      // +2: Goals Tracker's Days until due chip and its "Overdue" text (research/31 §8).
      // +12: the Ask AI action buttons, Insert, its done line and the group name, by literal.
      // +1: the "/" menu footer calls toolbox.closeMenu by literal (research/30 §B7c).
      // +1: the merge dialog's subtitle, tools.database.csvMergeDescription (research/31 §5a).
      // +2: a status option's "Set as default" and "Default" call templateSetDefault / templateDefault by literal.
      // +277: the twelve research/33 templates and Campaign / Content Calendar's off chips, views and page templates.
      // +2: rowEditedTodayAt and feedCreatedAt (research/35 §19).
      // +1: the form's respondent chip, formRespondentPill (research/36 §13).
      // +1: tools.file.preview, called by literal for the form's Preview button.
      // +3: the relative date chip's "This" label (filterDateThisMonth / filterDateThisYear) and the search empty state's searchClear, called by literal.
      // +3: the calendar and timeline "No date" popover's search and hints (findings-caltimeline C03/C04).
      // +2: the timeline's ‹ › labels, timelinePrevious / timelineNext (findings-caltimeline C05).
      // +2: the row page's "…" hint (peekActionsHint) and its "Edit view default" item, by literal.
      // +1: popover.filteredResults, the "/" menu's search header.
      // -2: tools.database.openRow and deleteRow; the list row lost its "›" and "×" (findings-listgallery L03).
      // -1: tools.database.galleryNew; the gallery tile reads tools.database.newPage (findings-listgallery L14).
      // +1: tools.database.addNewView, the Add view heading (feel/findings-toolbar V04).
      // -12: the 10 Add view descriptions, and duplicateView/deleteView now that the tab menu
      // reads "Duplicate view"/"Delete view" (feel/findings-toolbar V04, V07). The keys still ship.
      // -2: tools.database.addCard and addRow; the add buttons are named by their visible
      // "New page" text (axe label-content-name-mismatch). The keys still ship.
      // -9: the Ask AI action labels, now read as assistant.action.<skill id> (25d88cef).
      // +16: toolbox.preview.databaseFullPage, the Ask AI unlock/restore questions and answers, assistant.edited,
      // discardPartial, discardRestored, and the property menu's propertyTypeListHeading, editFormula, showNumber
      // and rollupTargetProperty, all by literal.
      // -2: tools.database.propertyNamePlaceholder (58acb411) and rollupProperty (47825485) lost their literal callers.
      // +1: tools.database.formulaLimitReached, the warning mark's label on a capped formula cell, by literal.
      // +6: the Edit property panel's rollupSelect, relationThisDatabase, relationRelatedToHint,
      // relationTwoWayEnable, relationTwoWayHint and rollupShowUniqueHint, by literal (1fb560cd).
      // +3: settingsSearchProperty, settingsOn and settingsOff gained literal callers in the same panel (1fb560cd).
      // +5: the Ask AI sharing question, its untitled form, Allow, Keep as is and Calendar sync, all by literal.
      // +4: groupSort, groupSortManual, groupSortAlphabetical and groupSortReverse gained literal callers
      // in the select option Sort row (a71fed2d).
      // +3: the button's Send message to agent action, its busy toast and its failed toast, by literal.
      // +1: its confirmation, tools.database.buttonAgentConfirm, by literal.
      // +1: tools.database.propertyNamePlaceholder is the table header "+" field's placeholder again, by literal.
      // +1: the table relation picker's "Select more" label, tools.database.relationSelectMore, by literal.
      // +1: a table rollup cell's Configure rollup button, tools.database.rollupConfigure, by literal.
      // +2: the table files panel's Upload and Link tabs, tools.database.filesTabUpload/filesTabLink, by literal.
      // +2: the Files Limit choice and its Replace row, tools.database.filesLimitOne/filesReplace, by literal.
      // +1: the URL header menu's Show full URL switch, by literal.
      // +1: tools.database.rollupProperty, called by literal in the rollup setup menu (moved from registered-namespace-compatible).
      // +2: the unset rollup setup menu's Relation and Property prompts, rollupSelectRelation/rollupSelectProperty, by literal.
      // +4: a table file's "⋯" menu, its label and its View original, Rename and Delete rows, by literal.
      // +2: the find bar's "Find or replace" placeholder and its "Not found", find.findOrReplace/find.notFound, by literal.
      // +3: the table relation picker's create row: its placeholder, "No results" and "New {page} in {database}", by literal.
      // +5: the Edit formula box's Built-ins label, "Preview with", "No output", "Type: {type}" and "{type} property.", by literal.
      // +1: Edit formula lost its Done button (formulaDone) and gained "Discard all changes" and "Debug mode", by literal.
      // +1: the table's CLOSE hint "Close side peek" (tools.database.closeSidePeek), by literal.
      // +3: the Edit formula list's General, People and pages, and Lists group headings, by literal.
      // +105: the Edit formula help pane's one-line description of every operator, value and function, by literal.
      // +3: "/" Link to page calls toolNames.pageLink, toolbox.preview.pageLink and tools.page.search by literal.
      // +6: the "@" menu's New page section and the picker's Searching… label, by literal.
      // +2: the table's full-screen toggle, tools.table.openFullScreen and closeFullScreen, by literal.
      // +1: a generic embed's click-to-load button, tools.embed.loadFrom, by literal.
      // +1: the notice when the host's frame check refuses an embed, tools.embed.checkBlocked, by literal.
      // +1: the notifier deck's close-all button, notifier.dismissAll, by literal.
      // +2: the table size card's "Pick on grid" / "Type numbers" button, by literal.
      // +2: Turn into page / Turn into inline database, tools.database.turnIntoPage and tools.page.turnIntoInlineDatabase.
      // -1: tools.database.deleteColumn moved to registered-namespace-compatible when the
      // board header's Delete column button was removed; the key still ships to every locale.
      // +3: undo and redo key presses announce a11y.undone, redone and nothingToRedo by literal.
      // +6: the emoji picker's chip labels, Recent row and Current icon kicker (tools.callout.*), by literal.
      // +1: the table footer's Count values label, tools.database.calcFooterCountValues, by literal.
      // +1: a markdown shortcut announces a11y.convertedTo by literal.
      // +1: an empty undo press announces a11y.nothingToUndo by literal.
      // +2: the emoji picker's empty stage, tools.callout.noIconYet and pickIconYouLike, by literal.
      // +5: the table footer's Unique, Empty, Not empty, Earliest and Latest labels (tools.database.calcFooter*), by literal.
      // -1: tools.database.columnTitlePlaceholder left the literal calls when "+ New group" began asking for the name.
      // +1: tools.database.openPagesNewTab labels the peek mode menu's new-tab row by literal.
      // +5: the code language picker's family labels (tools.code.family*), by literal.
      // -1: tools.code.suggested left the literal calls when the picker dropped Suggested (now catalog-only).
      // +1: the audio block's Compact setting calls tools.audio.compact by literal.
      // +5: the annotation ("Hint") tool's four tools.annotation.* strings and toolNames.annotation, the hint card's name, by literal.
      // +3: the Dashboard view's name, its Add widget button and its empty line (tools.database.viewTypeDashboard, dashboardAddWidget, dashboardEmpty), by literal.
      // +3: the dashboard menus call tools.database.chartTypeNumber, duplicateView and deleteView by literal (moved from registered-namespace-compatible).
      // +5: the video error card's title and detail lines (tools.video.errorUploadFailedDetail, errorFileTooLargeTitle, errorFileTooLargeDetail, errorUnplayableDetail, errorNotMediaUrlTitle), by literal.
      // +23: the page cover's 20 title.cover* keys and the database description's 3, by literal.
      // +11: the one-surface media empty state's sentences (tools.<tool>.emptyHint, emptyHintUpload, tools.image.emptyHintLink, emptyDropAnywhere, tools.audio.coverHint), by literal.
      // +1: the block menu's Move to item (blockSettings.moveTo), by literal.
      // -14: the media empty state lost its tabs, hint line and tablist name: tools.<tool>.emptyUpload,
      // emptyOrDropHere (tools.file.emptyDropHint), emptySourceAria, tools.audio.coverUpload and
      // coverSourceAria have no caller now. Still shipped: they are in BlokMessageKey since 2.1.0.
      // -1: tools.audio.coverOrDropHere has no caller: the ink well shows the uploader's sentence (coverHint). Still shipped.
      // -1: the audio error card dropped its badge; tools.audio.errorBadge has no caller now. Still shipped.
      // +22: every media error card has a title and a detail: the audio (10), file (8) and video (4) error*Title / error*Detail keys, by literal.
      // +28: the file preview's counts, pager, zoom, slide, status bar, table, wrap, copy, outline and log filter labels (tools.file.preview*), by literal.
      // +1: a negated filter chip reads "Not Red" (tools.database.filterPillNot), by literal.
      // +4: a dated filter chip reads "Before Nov 10" (tools.database.filterPillBefore, After, OnOrBefore, OnOrAfter), by literal.
      // +8: a one-unit relative date chip reads "Past week" (tools.database.filterRelativePast*/Next* per unit), by literal.
      // +5: an empty advanced rule value names what to pick (tools.database.filterSelect*), by literal.
      // +1: the Status filter's "Clear selection" row (tools.database.filterClearSelection), by literal.
      // +1: a view tab's hint "Table view of New database" (tools.database.tabViewOf), by literal.
      // +4: the PDF preview's password prompt, Open button and page names (tools.file.previewPdf*), by literal.
      // +1: a dashboard tab's hint "Dashboard view" (tools.database.tabView), by literal.
      // +1: the PDF thumbnail rail's toggle (tools.file.previewThumbnails), by literal.
      // +2: Round 24 layout rows (tools.database.galleryFitMedia, timelineSeparateDates) by literal.
      // -1: tools.database.timelineEndNone is now catalog-only (the end picker lost its None choice).
      // -1: the board's "Hidden groups" button is gone (tools.database.hiddenGroups left the catalog).
      // +2: the board's pinned strip calls tools.database.pinnedGroups and groupUnpin by literal.
      // +1: the pinned group modal's search field calls tools.database.searchPlaceholder by literal.
      // -1: tools.database.galleryFitImage is now catalog-only (the board says "Fit media").
      // -1: tools.database.timelineEndBy is now catalog-only (Start date and End date rows).
      // +3: the list's open button (openInCenterPeek, openAsPage) and the type menu's Number "?" (propertyTypeHelpNumber).
      // +1: the pinned group modal's sort chip calls tools.database.sortCount by literal.
      // -2: tools.file.cardFiles and cardFilesOne are gone (see registered-namespace-compatible).
      // -8: the file preview header shows no counts, so tools.file.previewPages, previewSheets, previewSlides,
      // previewRows and their One forms are gone.
      // +20: the type menu's "?" on every other type Round 27 read (tools.database.propertyTypeHelp*).
      // +1: ID's "?" (tools.database.propertyTypeHelpUniqueId), read in Round 28.
      // +3: the table's Load more ⋯ calls tableShowOnFirstLoad (new), settingsLoadLimit and settingsLoadLimitPages by literal.
      // -2 / +1: the row menu footer's rowLastEditedBy and rowWordCount went catalog-only; rowCounts joins its plurals.
      // +1: the view tab menu's Source row calls tools.database.settingsSource by literal.
      // +1: the table header row's ⋯ calls tools.database.tableShowHideProperties by literal.
      // +1: the status option menu's Group row calls tools.database.groupStatusGroup by literal.
      // +2: Edit property's Set as default confirm calls statusDefaultConfirm and its description by literal.
      // +1: the same confirm calls statusDefaultConfirmEmphasis by literal for its bold phrase.
      // +1: Edit property's add field calls addOptionPlaceholder by literal.
      // +1 / -1: the row page cover calls tools.database.downloadCover by literal; its Change
      // button now reads title.changeCover, so tools.database.changeCover left (see below).
      // +1: Move to's Workspace section calls tools.database.moveToWorkspace by literal.
      // -1: the database block menu now reads tools.database.turnIntoPage through its tools.database. prefix (see registered-namespace-compatible).
      // +2: the database block's Delete prompt calls trashDatabaseConfirm and its description by literal.
      // +2: Duplicate's submenu calls blockSettings.duplicateWithContent and duplicateWithoutContent by literal.
      // +3: the form builder calls formDeleteOption, formCheckboxLabelPlaceholder and formDropdownHint by literal.
      // +1: the link field calls tools.link.webPage by literal for web addresses.
      // +3: the link field calls its three refusal reasons (tools.link.invalidSpaces, invalidUnsafe, invalidKind) by literal.
      // -1: tools.database.groupWeekOf, now that a week group reads Intl's day range; still shipped.
      // +2: Card preview's Page properties group and Page content hint call their tools.database.galleryCardPreview* keys by literal.
      // -11: the table cell menu dropped Copy and Alignment (tools.table.copySelection,
      // tools.table.placement and its nine placement* option labels). They stay in every
      // locale for the same digest reason as tools.bookmark.error.
      // +1: the cell menu has its Alignment row back (tools.table.placement); its three rows
      // reuse tools.image.alignmentLeft/Center/Right.
      // +9: its nine spot rows call the tools.table.placement* labels again, by literal.
      // +6 / -8: the image studio calls editSectionLight, editSectionLooks, cropResetAll, compareOriginal
      // and compareEdited by literal, and the compare label calls tools.image.filterNone by literal.
      // Its mode tabs and local resets (tools.image.editModes, editModeAdjust, editModeFilters,
      // resetStraighten, resetBrightness, resetContrast, resetSaturation, resetFilter) lost their callers.
      // +1: the markup width row reads "Size" for text, by literal (tools.image.size).
      // +2: the tabs block menu names its two view rows with tools.tabs.layoutTop and layoutSide by literal.
      // +4: the breadcrumb's name, preview caption, "…" label and loading label, by literal.
      // +1: the breadcrumb navigator's Views section label, by literal.
      // +2: the "@" menu's Guest badge and the person card's local time (tools.page.mentionGuest, mentionLocalTime), by literal.
      // +1: a to-do's placeholder (tools.list.todoPlaceholder), by literal.
      // +6: the to-do's assignee and due date strings (TODO_KEYS in tools/list/constants.ts), by literal.
      // +5: the math block calls its four tools.math.* keys and toolbox.preview.math by literal.
      // +1: the table freeze divider's hint (tools.database.tableFreezeDragHint), by literal.
      // +1: the files box's "Download all" row (tools.database.filesDownloadAll), by literal.
      // +5: the "Move to" question and its refusal (tools.database.rowMove* and rowNotMovedComments), by literal.
      // +7: an old block that is only shown names itself with toolNames.bulletedList, numberedList, todoList,
      // toggleList, callout and quote (old-shape.ts), and the stub says tools.database.lockedButton under its words.
      // +4: the three keys of the bar over a phone's keyboard, and a key it calls by literal that was finite-dynamic.
      // +9: the "Dependencies" dialog (database-dependencies-dialog.ts) calls the seven tools.database.settingsDependenc*
      // labels and its two descriptions by literal.
      'executable-literal': 2318,
      // +10: the tabs block calls its 9 tools.tabs.* keys and toolbox.preview.tabs by literal.
      // toolNames.page moved here from finite-dynamic when the page-reference picker called it directly.
      // -5: tools.video.back/on/off/speedDecrease/speedIncrease left i18nLabel
      // when the video settings became one pane (1b400077); still shipped.
      // +3: toolNames.tabs (titleKey), searchTerms.tabs, toolNames.tab (block name).
      // +1: the "Linked view of data source" toolbox entry's toolNames.linkedDatabase.
      // +1: toolNames.askAi, the Ask AI inline tool's titleKey.
      // +6: the thinking menu's assistant.thinking.<level> labels.
      // +1: the Table view toolbox entry's toolNames.tableView (toolNames.mapView is a literal: the seeded map view's name).
      // +9: the Ask AI action labels, assistant.action.<skill id>.
      // +1: toolNames.databaseFullPage (f6d462a0).
      // +2: the picker's tools.page.moreResults_one/_other, a plural of one literal call.
      // +2: a11y.blocksConvertedTo_one/_other, a plural of the multi-block Turn into call.
      // +2: a11y.blocksDeleted_one/_other, a plural of the selected-block delete call.
      // +1: the audio seek slider's tools.audio.seek, built by i18nLabel like play and volume.
      // +4: the video speed submenu's back, speedDecrease, speedIncrease and the new speedNormal, built by i18nLabel.
      // -1: tools.video.ctxCopyUrl left the read-only video menu (catalog-only below).
      // -4: the paper player dropped the speed submenu, so tools.video.back, speedDecrease,
      // speedIncrease and speedNormal lost their i18nLabel calls (registered-namespace below).
      // +2: the breadcrumb menus' tools.breadcrumb.more_one/_other, via a count.
      // +4: toolNames.math (titleKey) and searchTerms.math, equation, formula.
      // -1: toolNames.database titles the database block menu by literal (blockMenu.titleKey).
      // -6: the six toolNames.* keys of old-shape.ts above; their toolbox titleKeys still use them too.
      'finite-dynamic': 139,
      // 12 of the 20 image darkroom keys are called by literal. The 8 filter
      // names stay here: filter-strip.ts builds them from the preset name.
      // +9: the markup tool names; markup-panel.ts builds them from a short key.
      // +6: the new shape names, built the same way.
      // +16: the new filter names, built from the preset name like the first 8.
      // +5: the video keys above.
      // -9: the shortcut sheet now names those 9 markup tools by literal.
      // +81: the database filter operators, number formats, date/time formats, show-as, visibility and
      // display-as choices are composed from tools.database.* namespaces.
      // +115: the database view settings panel builds its tools.database.* keys from a short name.
      // +57: formula error codes (formulaErrorKey), the 24 rollup functions (rollupFn.<fn>) and
      // the any/every/none rollup filter operators are composed from tools.database.* namespaces.
      // -1: tools.database.settingsOpenPagesIn moved to executable-literal (see above).
      // +43: the chart settings rows build their tools.database.chart* keys from a short name.
      // +1: the view settings panel builds tools.database.settingsMoreSettings from a short name.
      // +1: tools.database.layoutCustomizing, the old builder bar's title. Still shipped in every locale.
      // +1: tools.database.aiAutofillTriggerOn, the old trigger value. Still shipped in every locale.
      // +2: tools.database.searchLabel and searchPlaceholder lost their last literal caller with the builder bar search.
      // -2: tools.database.templateNew and templateUntitled gained literal callers in the row page template picker.
      // -1: tools.database.settingsTitle gained a literal caller in the builder's tab menu.
      // -1: tools.database.settingsDragToReorder gained a literal caller in the view overflow list.
      // +1: tools.database.aiAutofillNew, called through the view settings panel's namespaced t().
      // +5: "Save chart as…" swaps chartSavePng/chartSaveSvg for 7 chart export keys, all built from a short name.
      // -2: tools.database.automationPageAdded and filterValue gained literal callers in the button editor.
      // +11: the date reminder choices, built from tools.database.dateRemind.<offset>.
      // +6: the form auto-create prompt's five keys and the toolbar's "Share form", called through a namespaced t().
      // -2: settingsLayout and settingsPropertyVisibility, now also called by literal (see above).
      // +2: the map settings' Style section and Map by row, called through the panel's namespaced t().
      // +1: the view settings panel builds tools.database.settingsLockViews from a short name.
      // +8 / -1: the repeat interval's plural keys (templateRepeatEvery<Unit>_one/_other) replace templateRepeatEvery,
      // all built from a short name.
      // +25 / -2: the template banner's "Duplicate every…" summary, presets, ↻ hints and Cancel recurrence
      // replace templateRepeat and templateRepeatOff, all built from a short name.
      // +2: the feed summary's tools.database.feedCommentReplies_one/_other replace feedCommentReplyOne/feedCommentReplies.
      // +3 / -1: the number range's groupRange, groupRangeEvery and groupRangeExample replace groupRangeSize,
      // all built from a short name.
      // +21 / -12: Edit cadence's labels, Weekday and the unit plurals (templateRepeatUnit<Unit>_*) replace the
      // Every-N plurals and Daily/Weekly/Monthly/Yearly, all built from a short name.
      // +2: the gallery trash toast's screen-reader plural tools.database.blocksDeleted_one/_other.
      // +1: the view settings "Source" row, tools.database.settingsSource.
      // +6: Edit cadence's months row, "On the", the ordinals (templateRepeatOrdinal<Category>) and "Day", all built from a short name.
      // +1: the template menu's "Default" (tools.database.templateDefault, via the menu's prefixing t).
      // +1: tools.database.dateFormat.full (see executable-literal).
      // -2: see executable-literal ("More templates").
      // -2: see executable-literal (status default).
      // +2: the board's Card layout box (settingsCardLayout, settingsCardLayoutCompact), via the panel's prefixing t.
      // +1: the template row's "…" hint, tools.database.templateMore (research/30 X1).
      // -1: tools.file.preview moved to executable-literal (form Preview).
      // +1: the feed's Property visibility header, settingsShownInFeed, via the panel's prefixing t.
      // +1: Edit cadence's "Discard unsaved changes?" (templateRepeatDiscardTitle), via the panel's prefixing t.
      // +12: the relative date filter, filter bar minimize and template menu heading keys,
      // called through the database's prefixing t() (filterOperator.isBetween is composed from a short name).
      // +7: the other layouts' Property visibility headers (settingsShownIn<Layout>) and its search
      // (settingsSearchProperty), via the panel's prefixing t.
      // +2: tools.database.openRow and deleteRow (see executable-literal).
      // +1: tools.database.galleryNew (see executable-literal).
      // +12: see executable-literal (Add view descriptions, old tab menu labels).
      // +2: tools.database.addCard and addRow (see above).
      // +2: the formula errors tooComplex and patternTooComplex, composed from formulaErrorKey.
      // +2: propertyNamePlaceholder and rollupProperty (see executable-literal); still shipped.
      // -3: settingsSearchProperty, settingsOn and settingsOff (see executable-literal).
      // -4: the groupSort* keys (see executable-literal).
      // -1: propertyNamePlaceholder (see executable-literal).
      // -1: tools.database.rollupProperty (see executable-literal).
      // +3: the Filter / Sort pickers' filterByPlaceholder, sortByPlaceholder and filterAddAdvanced, via the tools.database t().
      // +2: View settings' settingsEditProperties and settingsNewProperty, via the panel's t().
      // +1: the empty Sort page's sortNew title, via the panel's t().
      // -1: the New menu's "Empty" row reads cellEmpty; templateEmptyPage is gone.
      // +1: tools.database.columnTitlePlaceholder, no longer called by literal; still shipped.
      // +3: the row-page "Updating layout for all pages" dialog's saveForAll* keys, via the controls' t().
      // +1: the date filter's "Custom date" row, tools.database.filterDateCustom (chip t() prefixes the namespace).
      // -3: chartTypeNumber, duplicateView and deleteView moved to executable-literal (dashboard menus).
      // -3: tools.video.back, speedDecrease and speedIncrease have a caller again (the speed submenu).
      // +14: the retired media empty state keys above.
      // +1: tools.audio.coverOrDropHere, above.
      // +2 / -1: the advanced chip's tools.database.filterRuleCount_one/_other replace filterRuleCount, via the controls' t().
      // +1: tools.audio.errorBadge, see above.
      // +1: a conditional color rule's Match option (tools.database.colorMatchOption), via the panel's t().
      // +1: a colour swatch's hint, "Blue background" (tools.database.colorBackgroundHint), via the panel's t().
      // +1: an empty Select colour rule value reads "Select..." (tools.database.colorValuePlaceholder), through the panel's t().
      // +2: the date filter field's placeholder and its presets ⌄ (tools.database.filterDatePlaceholder, filterDatePresets), through the chip's t().
      // +1: a Multi-select colour rule's "Match first option" (tools.database.colorMatchFirstOption), through the panel's t().
      // +1: a board colour rule's "Card background" (tools.database.colorCardBackground), through the panel's t().
      // +8: the typed-speed help line (tools.audio/video.speedEntryRange, TooHigh, TooLow, NotNumber), through speed-entry.ts's t().
      // +1: the Date filter's "Invalid date" message (tools.database.filterInvalidDate), through the chip's t().
      // -1: tools.database.searchPlaceholder is now called by literal (the pinned group modal).
      // +2: the Layout page's "Wrap page titles" and "Directly edit page name" (tools.database.settingsWrapPageTitles,
      // settingsDirectEditPageName), through the panel's t().
      // -1: tools.database.sortCount (see executable-literal).
      // +12: the file card's counts (tools.file.cardPages, cardLines, cardSheets, cardSlides, cardFiles, cardRows, each _one/_other);
      // the file tool picks the base key from a map, so no call names one by literal.
      // -2: settingsLoadLimit and settingsLoadLimitPages are now called by literal (see executable-literal).
      // +1: the select filter's token field calls filterOptionsPlaceholder through the chip's tools.database. prefix.
      // +1: a Feed's Layout page "Wrap properties" (tools.database.settingsWrapProperties), through the panel's t().
      // +8: Property visibility's "Hidden in <layout>" heads (settingsHiddenIn*, settingsHiddenProperties), picked from a map.
      // +4: the row menu footer's tools.database.rowWords_one/_other and rowCharacters_one/_other, via a count.
      // -1: tools.database.settingsSource is now called by literal (see executable-literal).
      // +8: View settings "Manage data sources" (settingsManageSources, manageSources*, manageSourcesViews_one/_other), through the panel's t().
      // -1: tools.database.groupStatusGroup is now called by literal (see executable-literal).
      // +1: tools.database.changeCover lost its literal caller; it shipped in 2.1.0, so it stays.
      // +1: tools.database.turnIntoPage, via the database block menu's prefix.
      // +2: trashDataSourcesConfirmDescription_one/_other, the database Delete prompt's plural text for 2+ data sources.
      // +6: the database Locked button's label, Re-lock, both unlock rows and its two hint lines, via the tools.database. prefix.
      // +1: tools.database.subGroupBy, the Sub-group page's "Sub-group by", via the panel's prefix.
      // +1: tools.database.groupWeekOf, above.
      // +1: tools.database.settingsHint, the toolbar Settings hint, via the view controls' prefix.
      // +8 / -1: the eight image keys above have no caller now; still shipped in every locale.
      // tools.image.filterNone is now called by literal.
      // -1: tools.image.size is now called by literal (see above).
      // +11: the read-only video menu's copy rows, Copied, and its statistics page, through tools.video.
      // +4: tools.video.back, speedDecrease, speedIncrease and speedNormal, above.
      // -9: the nine tools.table.placement* labels, called by literal again (see above).
      // +2: tools.database.tableFreezeColumns_one/_other; the caller passes the base key with a count.
      // -1: tools.database.lockedButton, called by literal in the stub (see above).
      // -7: the dependency settings' strings are literals now (above).
      'registered-namespace-compatible': 627,
      // +1: Settings › Group's pin button names itself with groupPin through the panel's tools.database. prefix.
      // +1: tools.database.galleryFitImage, above. +1: tools.database.timelineEndBy, above.
      // +2: tools.database.rowLastEditedBy and rowWordCount, above.
      // +1: tools.video.ctxCopyUrl, above.
      // -1: blockSettings.blocksSelected titles a mixed block menu again ("N blocks").
      'catalog-only': 12,
    });
    expect(
      [...lifecycle.entries()]
        .filter(([, category]) => category === 'catalog-only')
        .map(([key]) => key)
        .sort()
    ).toEqual([...CATALOG_ONLY_KEYS].sort());
  }, 60_000);

  it('classifies every new migration key as an executable literal with a direct caller', () => {
    const { lifecycle, directLiteralCalls } = getLifecycle();
    const migrationKeys = [
      'tools.video.statsResolution',
      'tools.video.statsDroppedFrames',
      'tools.video.statsBufferHealth',
      'tools.video.statsViewport',
      'tools.video.statsUnavailable',
      'tools.database.moreViews',
      'tools.video.errorNotMediaUrl',
      'tools.video.errorUnplayable',
    ];

    expect(migrationKeys.map(key => lifecycle.get(key)))
      .toEqual(Array.from({ length: migrationKeys.length }, () => 'executable-literal'));
    expect(migrationKeys.filter(key => !directLiteralCalls.has(key))).toEqual([]);
  }, 60_000);
});
