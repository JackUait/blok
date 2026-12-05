import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import editorEnglish from '../../../../src/components/i18n/locales/en.json';
import english from '../../i18n/en.json';
import { TOOL_SECTIONS } from './tools-data';

const cases = [
  {
    name: 'fallback',
    description: TOOL_SECTIONS.find(section => section.id === 'marker')?.description ?? '',
    messages: editorEnglish,
    tab: /\btabs?\b/i,
  },
  { name: 'English', description: english.tools.docs.marker.description, messages: editorEnglish, tab: /\btabs?\b/i },
];

describe('Marker picker instructions', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it.each(cases)('$name names the panel sections by their displayed labels, with no tabs', ({ description, messages, tab }) => {
    expect(description).not.toMatch(tab);
    expect(description).toContain(messages['tools.marker.textColor']);
    // The background column title, not the shorter mode word tools.marker.background.
    expect(description).toContain(messages['tools.colorPicker.backgroundColor']);
    expect(description).toContain(messages['tools.marker.default']);
  });
});
