import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validateAgainst } from '../../../../src/shared/schema/validate';
import { BUILT_IN_BLOCK_DESCRIPTIONS } from '../../../../src/shared/tool-descriptions';
import { DATABASE_DATA, describeDatabase } from '../../../../src/shared/tool-descriptions/database';
import { DATABASE_ROW_DATA, describeDatabaseRow } from '../../../../src/shared/tool-descriptions/database-row';
import { describeTable, TABLE_DATA } from '../../../../src/shared/tool-descriptions/table';
import { Database, DatabaseRow, Table } from '../../../../src/tools';
import { blokDocumentSchema } from '../../../../src/view/document-schema';
import type { BlokSchema, BlockToolDescription, DescribeBlockTool } from '../../../../types/tools/tool-description';

type ContainerName = 'table' | 'database' | 'database-row';

const CONTAINER_CLASSES: Array<{ name: ContainerName; toolClass: unknown }> = [
  { name: 'table', toolClass: Table },
  { name: 'database', toolClass: Database },
  { name: 'database-row', toolClass: DatabaseRow },
];

const hasDescribe = (tool: unknown): tool is { describe: DescribeBlockTool } =>
  typeof tool === 'function' && 'describe' in tool && typeof tool.describe === 'function';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('container self-description discovery', () => {
  it.each(CONTAINER_CLASSES)('$name: is discoverable in the shared registry', ({ name }) => {
    expect(typeof BUILT_IN_BLOCK_DESCRIPTIONS[name]).toBe('function');
  });

  it.each(CONTAINER_CLASSES)('$name: exposes a description through its public tool class', ({ toolClass }) => {
    expect(hasDescribe(toolClass)).toBe(true);
  });

  it('covers every published $defs entry', () => {
    expect(Object.keys(BUILT_IN_BLOCK_DESCRIPTIONS).sort())
      .toEqual(Object.keys(blokDocumentSchema.$defs).sort());
  });

  it('guards the container fields only their actions may change', () => {
    const describeTable = BUILT_IN_BLOCK_DESCRIPTIONS.table;
    const describeDatabase = BUILT_IN_BLOCK_DESCRIPTIONS.database;

    expect(typeof describeTable).toBe('function');
    expect(typeof describeDatabase).toBe('function');

    if (typeof describeTable !== 'function' || typeof describeDatabase !== 'function') {
      throw new Error('Table and database must expose descriptions.');
    }

    expect(describeTable({}).guardedFields).toEqual({ content: 'table.*' });
    expect(describeDatabase({}).guardedFields).toEqual({
      schema: 'database.*Property',
      views: 'database.*View',
      deletedProperties: 'database.*Property',
    });
  });
});

const CONTAINER_DESCRIPTIONS: Array<{
  name: ContainerName;
  toolClass: unknown;
  describeTool: (config?: Record<string, unknown>) => BlockToolDescription;
  data: BlokSchema;
  expected: {
    summary?: string;
    guidance: string;
    summaryFields: string[];
    guardedFields?: Record<string, string>;
  };
}> = [
  {
    name: 'table',
    toolClass: Table,
    describeTool: describeTable,
    data: TABLE_DATA,
    expected: {
      summary: 'A grid. Each cell holds child blocks; content maps cells to those block ids.',
      guidance: 'Create tables with table.create, never block.insert. Change rows, columns, merges and cell styles with the table.* actions; content cannot be written directly. To edit text in a cell, edit the cell\'s child block.',
      summaryFields: ['withHeadings', 'withHeadingColumn'],
      guardedFields: { content: 'table.*' },
    },
  },
  {
    name: 'database',
    toolClass: Database,
    describeTool: describeDatabase,
    data: DATABASE_DATA,
    expected: {
      summary: 'A database: a schema of properties and saved views. Rows are child database-row blocks.',
      guidance: 'Add rows with database.addRow and change their values with database.setRowValues. Delete, copy or move a row with database.deleteRow, database.duplicateRow and database.moveRowTo; block.delete and block.duplicate on a row do the same as the first two. While the database is locked, automations, source, hideDataSourceTitles and starter cannot change either. Change a view\'s settings (filters, sorts, grouping, columns, layout options) with database.updateView and its layout type with database.setLayout; add, rename, move, duplicate and delete views with the other database.* view actions. Change properties and options with the database.* property actions, and lock or unlock with database.setLock. Comment on rows with database.addComment, replyToComment, editComment, resolveComment and deleteComment. schema, views and deletedProperties cannot be written directly. A full read of a row adds computed: the read-only values its cells show, by property id (formula, rollup, relation with back-links, unique ID, created and edited time and person). Raw values, no number format: times as ISO instants, people as [{ "id", "name" }] with name only when the host\'s people directory knows them, a unique ID as shown ("T-1"). { "unavailable": reason } marks one it cannot work out. In the editor, your row edits in the open document fire what a person\'s edits fire: the database\'s automations, AI autofill and the host\'s row sync. A locked database runs no automations, and an automation\'s writes start no other automation. Row edits in another page\'s document, and in every other runtime, run no automations: only the document changes.',
      summaryFields: ['title', 'activeViewId'],
      guardedFields: {
        schema: 'database.*Property',
        views: 'database.*View',
        deletedProperties: 'database.*Property',
      },
    },
  },
  {
    name: 'database-row',
    toolClass: DatabaseRow,
    describeTool: describeDatabaseRow,
    data: DATABASE_ROW_DATA,
    expected: {
      summary: 'One row of a database. Its child blocks are its page body. An optional pageId points to a separate body document instead.',
      guidance: 'Write row values with database.setRowValues on the parent database: the title mirrors the title property. block.delete and block.duplicate on a row run database.deleteRow and database.duplicateRow.',
      guardedFields: { properties: 'database.setRowValues' },
      summaryFields: ['title'],
    },
  },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const VALID_SAVED_SHAPES: Array<{ name: ContainerName; scenario: string; data: Record<string, unknown> }> = [
  {
    name: 'table',
    scenario: 'a cell with no child blocks',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: [] }]] },
  },
  {
    name: 'table',
    scenario: 'saved cell references, styles, merge geometry and column sizing',
    data: {
      withHeadings: true,
      withHeadingColumn: true,
      stretched: true,
      content: [[
        {
          blocks: ['cell-a', 'cell-b'],
          id: 'col-a',
          rowId: 'row-a',
          text: '<b>Ship it</b>',
          color: 'yellow',
          textColor: 'red',
          placement: 'middle-center',
          colspan: 2,
          rowspan: 1,
        },
        { blocks: [], id: 'col-b', rowId: 'row-a', mergedInto: [0, 0] },
      ]],
      colWidths: [120, 180],
      initialColWidth: 150,
      textSize: 'comfortable',
    },
  },
  {
    name: 'table',
    scenario: 'legacy plain-text cells',
    data: { withHeadings: false, withHeadingColumn: false, content: [['Legacy cell']] },
  },
  {
    name: 'database',
    scenario: 'a title, typed properties, select options and saved views',
    data: {
      title: 'Tasks',
      activeViewId: 'view-table',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        {
          id: 'status',
          name: 'Status',
          type: 'select',
          position: 'a1',
          config: {
            options: [
              { id: 'todo', label: 'To do', color: 'gray', position: 'a0' },
              { id: 'done', label: 'Done', position: 'a1' },
            ],
          },
        },
        { id: 'details', name: 'Details', type: 'richText', position: 'a2' },
      ],
      views: [
        {
          id: 'view-table',
          name: 'All',
          type: 'table',
          position: 'a0',
          sorts: [{ propertyId: 'name', direction: 'asc' }],
          filters: [{ propertyId: 'status', operator: 'is', value: 'todo' }],
          visibleProperties: ['name', 'status'],
        },
        {
          id: 'view-board',
          name: 'Board',
          type: 'board',
          position: 'a1',
          groupBy: 'status',
          sorts: [],
          filters: [],
          visibleProperties: ['name'],
        },
      ],
    },
  },
  {
    name: 'database',
    scenario: 'a table view with per-property settings, calculations and layout options',
    data: {
      activeViewId: 'view-table',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
      ],
      views: [{
        id: 'view-table',
        name: 'Table',
        type: 'table',
        position: 'a0',
        sorts: [],
        filters: [],
        visibleProperties: ['due'],
        properties: [{ id: 'name', visible: true, width: 280, wrap: false }, { id: 'due' }],
        wrapCells: true,
        frozenColumnCount: 1,
        showVerticalLines: false,
        loadLimit: 25,
        calculations: [{ id: 'due', fn: 'earliest_date' }],
        openPagesIn: 'center',
      }],
    },
  },
  {
    name: 'database',
    scenario: 'every Phase 2 property type with its settings',
    data: {
      activeViewId: 'v',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0', description: 'The task', icon: '📌' },
        {
          id: 'st', name: 'Progress', type: 'status', position: 'a1', pageVisibility: 'hideWhenEmpty',
          config: { options: [{ id: 's1', label: 'Not started', color: 'gray', position: 'a0', groupId: 'todo' }] },
          status: { groups: [{ id: 'todo', kind: 'todo', name: 'To-do', color: 'gray', position: 'a0' }], showAs: 'checkbox' },
        },
        { id: 'n', name: 'Amount', type: 'number', position: 'a2', number: { format: 'dollar', decimals: 2, showAs: 'bar', color: 'green', divideBy: 500, showNumber: false } },
        { id: 'd', name: 'Due', type: 'date', position: 'a3', date: { dateFormat: 'relative', timeFormat: '24_hour', timeZone: 'Asia/Tokyo' } },
        { id: 'm', name: 'Mail', type: 'email', position: 'a4' },
        { id: 't', name: 'Tel', type: 'phone', position: 'a5' },
        { id: 'p', name: 'Owner', type: 'person', position: 'a6', person: { limit: 1, default: 'createdBy', notifications: 'none' } },
        { id: 'f', name: 'Files', type: 'files', position: 'a7' },
        { id: 'ct', name: 'Created', type: 'createdTime', position: 'a8' },
        { id: 'et', name: 'Edited', type: 'lastEditedTime', position: 'a9' },
        { id: 'cb', name: 'Creator', type: 'createdBy', position: 'b0' },
        { id: 'eb', name: 'Editor', type: 'lastEditedBy', position: 'b1' },
        { id: 'id', name: 'Code', type: 'uniqueId', position: 'b2', uniqueId: { prefix: 'TASK' } },
      ],
      views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', groupBy: 'st', groupByStatus: 'group', sorts: [], filters: [], visibleProperties: [] }],
    },
  },
  {
    name: 'database',
    scenario: 'relation, rollup and formula properties',
    data: {
      activeViewId: 'v',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'hours', name: 'Hours', type: 'number', position: 'a1' },
        { id: 'rel', name: 'Related', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', limit: 1, twoWay: true, syncedPropertyId: 'back' } },
        { id: 'far', name: 'Elsewhere', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db2', targetDocumentId: 'doc2', limit: null } },
        { id: 'roll', name: 'Total', type: 'rollup', position: 'a4', rollup: { relationPropertyId: 'rel', targetPropertyId: 'hours', function: 'sum' }, number: { format: 'number' } },
        { id: 'fx', name: 'Double', type: 'formula', position: 'a5', formula: { expression: '{{property:hours}} * 2' } },
      ],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [{ propertyId: 'roll', operator: 'any', value: [] }], visibleProperties: [] }],
    },
  },
  {
    name: 'database',
    scenario: 'sub-items, dependencies, a button property, a default template and sub-item view settings',
    data: {
      activeViewId: 'v',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0', defaultTemplateId: 'tpl' },
        { id: 'parent', name: 'Parent item', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db', limit: 1, twoWay: true, syncedPropertyId: 'subs', role: 'parentItem' } },
        { id: 'subs', name: 'Sub-items', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'parent', role: 'subItems' } },
        {
          id: 'blockedBy', name: 'Blocked by', type: 'relation', position: 'a3',
          relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blocking', role: 'blockedBy' },
          dependency: { shift: 'maintain', avoidWeekends: true },
        },
        { id: 'blocking', name: 'Blocking', type: 'relation', position: 'a4', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blockedBy', role: 'blocking' } },
        {
          id: 'btn', name: 'Done', type: 'button', position: 'a5',
          button: {
            label: 'Mark done',
            buttonActions: [
              { id: 'a1', type: 'editProperty', propertyId: 'name', value: 'Done' },
              { id: 'a2', type: 'insertBlocks', blocks: [{ id: 'b1', type: 'paragraph', data: { text: 'Hi' } }] },
              { id: 'a3', type: 'openPage' },
              { id: 'a4', type: 'callback', name: 'webhook' },
            ],
          },
        },
      ],
      views: [
        { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], subItemsDisplay: 'nested', subItemsFilter: 'parentsAndSubItems', arrowsBy: 'blockedBy' },
      ],
    },
  },
  {
    name: 'database',
    scenario: "a button with Notion's actions: add page, edit pages, confirmation, variables, notification",
    data: {
      activeViewId: 'v',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'owner', name: 'Owner', type: 'person', position: 'a1' },
        {
          id: 'btn', name: 'Go', type: 'button', position: 'a2',
          button: {
            buttonActions: [
              { id: 'c', type: 'showConfirmation', message: 'Sure?', confirmLabel: 'Continue', cancelLabel: 'Cancel' },
              { id: 'p', type: 'addPage', databaseId: 'db2', name: 'Follow-up', edits: [{ id: 'e1', propertyId: 'due', value: '@today' }] },
              { id: 'e', type: 'editPages', target: { type: 'addedPage', stepId: 'p' }, edits: [{ id: 'e2', propertyId: 'done', value: true }] },
              {
                id: 'f', type: 'editPages',
                target: { type: 'database', databaseId: 'db2', filters: [{ propertyId: 'done', operator: 'is', value: false }], filterTree: { id: 'g', conjunction: 'and', filterRules: [] } },
                edits: [],
              },
              { id: 't', type: 'editPages', target: { type: 'thisPage' } },
              { id: 'v', type: 'defineVariables', variables: [{ id: 'v1', name: 'Variable 1', kind: 'formula', value: '1 + 1' }] },
              { id: 'n', type: 'sendNotification', recipients: { type: 'property', propertyId: 'owner' }, message: 'Ready' },
              { id: 'm', type: 'sendNotification', recipients: { type: 'people', people: [{ id: 'u1' }] } },
              { id: 'o', type: 'openPage', stepId: 'p' },
            ],
          },
        },
      ],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
    },
  },
  {
    name: 'database',
    scenario: 'a linked database pointing at a source block',
    data: {
      activeViewId: 'v',
      source: { databaseId: 'db', documentId: 'doc-2' },
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
    },
  },
  {
    name: 'database-row',
    scenario: 'a repeating page template',
    data: { properties: { name: 'Weekly' }, position: 'a0', template: true, repeat: { frequency: 'weekly', interval: 2, start: '2026-10-12T09:00:00.000Z', lastRunAt: '2026-10-12T09:00:00.000Z' } },
  },
  {
    name: 'database-row',
    scenario: 'a template repeating on weekdays until an end',
    data: { properties: { name: 'Standup' }, position: 'a0', template: true, repeat: { frequency: 'weekly', weekdays: [1, 2, 3, 4, 5], start: '2026-10-12T09:00:00.000Z', end: '2026-12-31T00:00:00.000Z' } },
  },
  {
    name: 'database-row',
    scenario: 'relation values are row id objects',
    data: { properties: { rel: [{ id: 'row-2' }, { id: 'row-3' }] }, position: 'a0' },
  },
  {
    name: 'database-row',
    scenario: 'person and file values, and a value kept by a type change',
    data: {
      properties: { p: [{ id: 'u1' }], f: [{ id: 'f1', name: 'a.pdf', url: 'https://x.io/a.pdf' }], id: 7 },
      position: 'a0',
      convertedValues: { n: { type: 'text', value: '007' } },
    },
  },
  {
    name: 'database',
    scenario: 'a view with an advanced filter tree, group settings, color rules and a lock',
    data: {
      activeViewId: 'view-board',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0', databaseLocked: true },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
        { id: 'stage', name: 'Stage', type: 'select', position: 'a2', config: { options: [] } },
      ],
      views: [{
        id: 'view-board',
        name: 'Board',
        type: 'board',
        position: 'a0',
        groupBy: 'stage',
        sorts: [{ id: 's1', propertyId: 'due', direction: 'desc' }],
        filters: [{ id: 'f1', propertyId: 'due', operator: 'past_week', value: null }],
        visibleProperties: [],
        filterTree: {
          id: 'root',
          conjunction: 'and',
          filterRules: [
            { id: 'r1', propertyId: 'name', operator: 'contains', value: 'a' },
            {
              id: 'g2',
              conjunction: 'or',
              filterRules: [{
                id: 'g3',
                conjunction: 'and',
                filterRules: [{ id: 'r2', propertyId: 'due', operator: 'relative_to_today', value: 'next:2:week' }],
              }],
            },
          ],
        },
        groupSettings: { sort: 'ascending', hideEmptyGroups: true, colorColumns: false },
        subGroupBy: 'due',
        subGroupSettings: { dateBy: 'week', weekStart: 1 },
        hiddenGroups: [{ id: 'stage-a' }],
        collapsedGroups: [{ id: 'sub:week:2026-10-05' }],
        colorRules: [{ id: 'c1', propertyId: 'due', operator: 'is_not_empty', value: null, color: 'green', applyTo: 'property' }],
        showPageIcon: false,
      }],
    },
  },
  {
    name: 'database',
    scenario: 'a row page layout on the title property',
    data: {
      activeViewId: 'v',
      schema: [
        {
          id: 'name',
          name: 'Name',
          type: 'title',
          position: 'a0',
          pageLayoutStructure: 'tabbed',
          pageLayoutGroupIn: 'panel',
          pageLayoutPropertyIcons: false,
          pageLayoutSections: [{ id: 's1', name: 'Planning' }],
          pageLayoutPlacements: [{ id: 'due', place: 'heading' }, { id: 'stage', place: 'section', sectionId: 's1' }],
        },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
        { id: 'stage', name: 'Stage', type: 'select', position: 'a2', config: { options: [] } },
      ],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
    },
  },
  {
    name: 'database',
    scenario: 'gallery and calendar views with their layout settings',
    data: {
      activeViewId: 'view-gallery',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
      ],
      views: [
        {
          id: 'view-gallery',
          name: 'Gallery',
          type: 'gallery',
          position: 'a0',
          sorts: [],
          filters: [],
          visibleProperties: [],
          cardSize: 'large',
          cardPreview: 'property:due',
          fitImage: true,
        },
        {
          id: 'view-calendar',
          name: 'Calendar',
          type: 'calendar',
          position: 'a1',
          sorts: [],
          filters: [],
          visibleProperties: [],
          calendarBy: 'due',
          calendarRange: 'week',
          showWeekends: false,
        },
      ],
    },
  },
  {
    name: 'database',
    scenario: 'a timeline view with its layout settings and a board with card settings',
    data: {
      activeViewId: 'view-timeline',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'start', name: 'Start', type: 'date', position: 'a1' },
        { id: 'end', name: 'End', type: 'date', position: 'a2' },
      ],
      views: [
        {
          id: 'view-timeline',
          name: 'Timeline',
          type: 'timeline',
          position: 'a0',
          sorts: [],
          filters: [],
          visibleProperties: [],
          timelineBy: 'start',
          timelineEndBy: 'end',
          timelineZoom: '5_years',
          timelineCenter: '2026-10-09',
          showTimelineTable: true,
          tableProperties: [{ id: 'start', visible: true, width: 120 }],
          arrowsBy: 'blocked-by',
        },
        {
          id: 'view-board',
          name: 'Board',
          type: 'board',
          position: 'a1',
          sorts: [],
          filters: [],
          visibleProperties: [],
          cardSize: 'small',
          cardPreview: 'cover',
          fitImage: true,
        },
      ],
    },
  },
  {
    name: 'database-row',
    scenario: 'a legacy row with no top-level title or pageId',
    data: {
      properties: {
        name: 'Legacy row',
        details: { blocks: [{ type: 'paragraph', data: { text: 'Legacy body' } }] },
      },
      position: 'a0',
    },
  },
  {
    name: 'database-row',
    scenario: 'a mirrored title and optional separate page pointer',
    data: {
      properties: {
        name: 'Ship it',
        count: 3,
        complete: false,
        labels: ['todo', 'next'],
        empty: null,
      },
      position: 'a1',
      title: 'Ship it',
      pageId: 'row-page',
    },
  },
];

const INVALID_SAVED_SHAPES: Array<{ name: ContainerName; scenario: string; data: Record<string, unknown> }> = [
  {
    name: 'table',
    scenario: 'a cell without block references',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ id: 'col-a' }]] },
  },
  {
    name: 'table',
    scenario: 'a zero merge span',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [[{ blocks: [], rowspan: 0 }]],
    },
  },
  {
    name: 'table',
    scenario: 'unsaved block seeds in a cell',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [[{ blocks: [], blockData: [{ tool: 'paragraph', data: { text: [] } }] }]],
    },
  },
  {
    name: 'database',
    scenario: 'an advanced filter nested four layers deep',
    data: {
      activeViewId: 'v',
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{
        id: 'v', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [],
        filterTree: {
          id: 'g1', conjunction: 'and', filterRules: [{
            id: 'g2', conjunction: 'and', filterRules: [{
              id: 'g3', conjunction: 'and', filterRules: [{ id: 'g4', conjunction: 'and', filterRules: [] }],
            }],
          }],
        },
      }],
    },
  },
  {
    name: 'database',
    scenario: 'a color rule without an id',
    data: {
      activeViewId: 'v',
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{
        id: 'v', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [],
        colorRules: [{ propertyId: 'name', operator: 'is_empty', value: null, color: 'red' }],
      }],
    },
  },
  {
    name: 'database',
    scenario: 'an empty view list',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [],
      activeViewId: 'missing',
    },
  },
  {
    name: 'database',
    scenario: 'an unsupported property type',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'unsupported', position: 'a0' }],
      views: [{
        id: 'view-table', name: 'All', type: 'table', position: 'a0',
        sorts: [], filters: [], visibleProperties: ['name'],
      }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'a number format Notion does not have',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }, { id: 'n', name: 'N', type: 'number', position: 'a1', number: { format: 'doubloon' } }],
      views: [{ id: 'v', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
  },
  {
    name: 'database',
    scenario: 'a page visibility Notion does not have',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0', pageVisibility: 'sometimes' }],
      views: [{ id: 'v', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
  },
  {
    name: 'database',
    scenario: 'a missing activeViewId',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{
        id: 'view-table', name: 'All', type: 'table', position: 'a0',
        sorts: [], filters: [], visibleProperties: ['name'],
      }],
    },
  },
  {
    name: 'database',
    scenario: 'a load limit Notion does not offer',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], loadLimit: 30 }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'an unknown calculation',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], calculations: [{ id: 'name', fn: 'mode' }] }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'a property setting without an id',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], properties: [{ visible: true }] }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'an unknown place to open pages',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], openPagesIn: 'tab' }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'a negative frozen column count',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], frozenColumnCount: -1 }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database',
    scenario: 'property icons stored as on (only false is saved)',
    data: {
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0', pageLayoutPropertyIcons: true }],
      views: [{ id: 'view-table', name: 'All', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'view-table',
    },
  },
  {
    name: 'database-row',
    scenario: 'an empty pageId',
    data: { properties: { name: 'Ship it' }, position: 'a0', pageId: '' },
  },
  {
    name: 'database-row',
    scenario: 'a missing position',
    data: { properties: { name: 'Ship it' } },
  },
];

describe('container self-description schema and metadata', () => {
  it.each(CONTAINER_DESCRIPTIONS)('$name: reuses the pinned saved schema without key-order drift', ({
    name, describeTool, data,
  }) => {
    const snapshot = readFileSync(resolve(__dirname, '../../view/__snapshots__/document-schema.json'), 'utf8');

    expect(createHash('sha256').update(snapshot).digest('hex'))
      .toBe('cc1475cd1998c970ef192b58e45902067958dd3cadb958a80608e1089b2b82b9');

    const published: unknown = JSON.parse(snapshot);

    if (!isRecord(published) || !isRecord(published.$defs)) {
      throw new Error('Published schema must expose $defs.');
    }

    expect(data).toEqual(published.$defs[name]);
    expect(JSON.stringify(data)).toBe(JSON.stringify(published.$defs[name]));
    expect(describeTool().data).toBe(data);
    expect(blokDocumentSchema.$defs[name]).toBe(data);
  });

  it.each(CONTAINER_DESCRIPTIONS)('$name: exposes the same factory through registry and class', ({
    name, toolClass, describeTool,
  }) => {
    expect(BUILT_IN_BLOCK_DESCRIPTIONS[name]).toBe(describeTool);
    expect(hasDescribe(toolClass)).toBe(true);

    if (!hasDescribe(toolClass)) {
      throw new Error(`${name} must expose describe.`);
    }

    expect(toolClass.describe).toBe(describeTool);
    expect(toolClass.describe({})).toEqual(describeTool({}));
  });

  it.each(CONTAINER_DESCRIPTIONS)('$name: advertises the specified guards, summaries and action guidance', ({
    describeTool, expected,
  }) => {
    const description = describeTool();

    expect(description.guardedFields).toEqual(expected.guardedFields);
    expect(description.summaryFields).toEqual(expected.summaryFields);
    expect(description.guidance).toBe(expected.guidance);

    if (expected.summary !== undefined) {
      expect(description.summary).toBe(expected.summary);
    }
  });

  it.each(CONTAINER_DESCRIPTIONS)('$name: ignores config without changing it', ({ describeTool }) => {
    const config = Object.freeze({
      rows: 2,
      cols: 4,
      withHeadings: true,
      withHeadingColumn: true,
      stretched: true,
      restrictedTools: Object.freeze(['image']),
      rowPages: Object.freeze({ hostMarker: 'unchanged' }),
      unknown: Object.freeze({ enabled: true }),
    });
    const before = JSON.stringify(config);

    expect(describeTool(config)).toEqual(describeTool());
    expect(JSON.stringify(config)).toBe(before);
  });

  it.each(VALID_SAVED_SHAPES)('$name: accepts $scenario', ({ name, data }) => {
    const describeTool = BUILT_IN_BLOCK_DESCRIPTIONS[name];

    if (typeof describeTool !== 'function') {
      throw new Error(`${name} must be discoverable.`);
    }

    expect(validateAgainst(describeTool({}).data, data)).toEqual([]);
  });

  it.each(INVALID_SAVED_SHAPES)('$name: rejects $scenario', ({ name, data }) => {
    const describeTool = BUILT_IN_BLOCK_DESCRIPTIONS[name];

    if (typeof describeTool !== 'function') {
      throw new Error(`${name} must be discoverable.`);
    }

    expect(validateAgainst(describeTool({}).data, data).length).toBeGreaterThan(0);
  });
});
