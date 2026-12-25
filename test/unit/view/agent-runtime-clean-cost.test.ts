import { describe, expect, it } from 'vitest';
import type { ToolSanitizerConfig } from '../../../types';
import { createHeadlessPorts } from '../../../src/view/agent-runtime';

/** Ports for one tool, counting how often its allowlist is read. */
const countedPorts = (): { reads: () => number; clean: (text: unknown) => unknown } => {
  const count = { reads: 0 };
  const allowed = {
    get b(): boolean {
      count.reads += 1;

      return true;
    },
  };
  const ports = createHeadlessPorts({
    sanitizeFor: () => ({ text: allowed }) as ToolSanitizerConfig,
    richTextFieldsFor: () => ['text'],
    globalSanitizer: { i: {} },
  });

  return { reads: () => count.reads, clean: (text) => ports.sanitizeBlockData('paragraph', { text }).text };
};

describe('cleaning the fields of a big batch', () => {
  it('reads no rules for plain text', () => {
    const { reads, clean } = countedPorts();

    expect(clean([{ text: 'plain', marks: undefined }])).toEqual([{ text: 'plain' }]);
    expect(clean('plain')).toEqual([{ text: 'plain' }]);
    expect(reads()).toBe(0);
  });

  it('merges the rules of a tool once', () => {
    const { reads, clean } = countedPorts();

    expect(clean('<b>a</b><u>b</u>')).toEqual([{ text: 'a', marks: { bold: true } }, { text: 'b' }]);
    const once = reads();

    expect(clean('<b>c</b><i>d</i>')).toEqual([{ text: 'c', marks: { bold: true } }, { text: 'd', marks: { italic: true } }]);
    expect(once).toBeGreaterThan(0);
    expect(reads()).toBe(once);
  });
});
