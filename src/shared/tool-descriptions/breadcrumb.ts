import type { BlockToolDescription } from '../../../types/tools/tool-description';

export const BREADCRUMB_DATA = {
  type: 'object',
  description: 'The path from the top page down to this one. The path is read from the host each time and never saved.',
  additionalProperties: false,
  properties: {},
};

export const describeBreadcrumb = (_config: Record<string, unknown> = {}): BlockToolDescription => ({
  summary: 'Shows where the current page sits: the pages above it, top first, then the page itself.',
  guidance: 'It stores nothing. The pages come from the page tool\'s trail hook, so moving or renaming a page updates it.',
  data: BREADCRUMB_DATA,
  defaultData: {},
});
