// docs/src/components/api/api-nav.ts

export const SIDEBAR_GROUPS: ReadonlyArray<{ key: string; moduleIds: string[] }> = [
  { key: 'gettingStarted', moduleIds: ['quick-start', 'tutorial', 'concepts', 'custom-block-tool', 'tab-sync'] },
  { key: 'core', moduleIds: ['core', 'config', 'blocks-api', 'block-api', 'saver-api', 'view-api'] },
  { key: 'editing', moduleIds: ['caret-api', 'selection-api', 'marks-api', 'styles-api', 'history-api'] },
  { key: 'interface', moduleIds: ['toolbar-api', 'inline-toolbar-api', 'ui-api', 'notifier-api', 'tooltip-api', 'theme-api', 'contrast-api', 'width-api', 'placeholder-api', 'title-api', 'accessibility'] },
  { key: 'extending', moduleIds: ['tools-api', 'uploader-api', 'events-api', 'listeners-api', 'view-state-api', 'agent-api', 'sanitizer-api', 'readonly-api', 'i18n-api', 'embed-safety', 'dev-override-seam'] },
  { key: 'dataTypes', moduleIds: ['output-data', 'block-data'] },
  { key: 'adapters', moduleIds: ['blok-editor', 'use-blocks', 'use-blok-ready'] },
];

export const MODULE_ORDER: string[] = SIDEBAR_GROUPS.flatMap((g) => g.moduleIds);

/**
 * Docs pages that are not API sections: each renders its own body. Kept out of
 * MODULE_ORDER, which must match API_SECTIONS one to one.
 */
export const STORAGE_PAGE_IDS: readonly string[] = ['presets', 'server'];

export const STORAGE_GROUP_TITLE_EN = 'Storage & server';

export const GROUP_TITLES_EN: Record<string, string> = {
  gettingStarted: 'Getting started',
  core: 'Core',
  editing: 'Editing',
  interface: 'Interface',
  extending: 'Extending & system',
  dataTypes: 'Data types',
  adapters: 'Framework adapters',
};

export const MODULE_LABELS_EN: Record<string, string> = {
  'quick-start': 'Quick Start',
  tutorial: 'Build your first editor',
  concepts: 'Everything is a block',
  'custom-block-tool': 'Create a custom block tool',
  'tab-sync': 'Tab sync',
  core: 'Blok Class',
  config: 'Configuration',
  'blocks-api': 'Blocks',
  'block-api': 'BlockAPI',
  'caret-api': 'Caret',
  'selection-api': 'Selection',
  'marks-api': 'Marks',
  'styles-api': 'Styles',
  'history-api': 'History',
  'toolbar-api': 'Toolbar',
  'inline-toolbar-api': 'InlineToolbar',
  'ui-api': 'UI',
  'notifier-api': 'Notifier',
  'tooltip-api': 'Tooltip',
  'theme-api': 'Theme',
  'contrast-api': 'Contrast',
  'width-api': 'Width',
  'placeholder-api': 'Placeholder',
  'title-api': 'Title',
  'tools-api': 'Tools',
  'uploader-api': 'Uploader',
  'events-api': 'Events',
  'listeners-api': 'Listeners',
  'view-state-api': 'ViewState',
  'agent-api': 'Agent',
  'sanitizer-api': 'Sanitizer',
  'readonly-api': 'ReadOnly',
  'i18n-api': 'I18n',
  'saver-api': 'Saver',
  'view-api': 'View renderer',
  'embed-safety': 'Embedding any URL safely',
  accessibility: 'Accessibility',
  'dev-override-seam': 'Dev override seam',
  'output-data': 'OutputData',
  'block-data': 'BlockData',
  'blok-editor': 'BlokEditor component',
  'use-blocks': 'useBlocks',
  'use-blok-ready': 'useBlokReady',
};

/**
 * Map a legacy single-page hash (e.g. "config-holder", "caret-api-focus", "caret-api")
 * to its owning module + the in-page anchor to scroll to. Uses longest matching
 * section-id prefix so multi-word ids like "caret-api" win over "core".
 *
 * Uses MODULE_ORDER (the flat ordered list of all known section IDs) rather than
 * importing API_SECTIONS from api-data.ts, which avoids a circular-module
 * evaluation cycle (api-data.ts imports SIDEBAR_GROUPS etc. from this file).
 * The test asserts MODULE_ORDER and API_SECTIONS cover the same IDs, so the
 * resolver is complete.
 */
export const resolveLegacyHash = (hash: string): { moduleId: string; anchor?: string } | null => {
  if (MODULE_ORDER.includes(hash)) {
    return { moduleId: hash, anchor: undefined };
  }
  const owner = MODULE_ORDER
    .filter((id) => hash.startsWith(`${id}-`))
    .sort((a, b) => b.length - a.length)[0];
  if (owner) {
    return { moduleId: owner, anchor: hash };
  }
  return null;
};
