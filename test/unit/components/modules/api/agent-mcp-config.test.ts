import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { parseCustomToolsFile, parseOverridesFile } from '../../../../../src/shared/mcp/custom-tools-file';
import { Header } from '../../../../../src/tools/header';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { mcpContractsFor } from '../../../../../src/view/mcp-contracts';
import { BLOCK_CLASSES, builtInEditorTools, INLINE_CLASSES } from '../../../shared/tool-descriptions/built-in-tools';

import type { Agent, BlokConfig } from '../../../../../types';
import type { BlokToolManifest } from '../../../../../types/tool-manifest';

interface TestEditor {
  isReady: Promise<unknown>;
  destroy: () => void;
  agent: Agent;
}

class Note {
  public static get toolbox(): { title: string } {
    return { title: 'Note' };
  }

  public static describe(): { summary: string; data: Record<string, unknown> } {
    return { summary: 'A note.', data: { type: 'object', properties: { text: { type: 'string' } } } };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, unknown> {
    return {};
  }
}

class Plain {
  public static get toolbox(): { title: string } {
    return { title: 'Plain' };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, unknown> {
    return {};
  }
}

class Kbd {
  public static isInline = true;
  public static title = 'Keyboard';
  public static sanitize = { kbd: { 'data-key': true } };
  public render(): HTMLElement {
    return document.createElement('button');
  }
}

/** A rule a JSON file cannot hold. */
class Fancy {
  public static isInline = true;
  public static title = 'Fancy';
  public static sanitize = { span: (): boolean => true };
  public render(): HTMLElement {
    return document.createElement('button');
  }
}

const editors: TestEditor[] = [];

const createEditor = async (config: Partial<BlokConfig>): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({ holder, tabSync: false, ...config }) as unknown as TestEditor;

  editors.push(editor);
  await editor.isReady;

  return editor;
};

/** What blok-mcp serves for the exported files, read the way its CLI reads them. */
const servedBy = async (editor: TestEditor): Promise<{ manifest: BlokToolManifest; warnings: string[] }> => {
  const exported = await editor.agent.mcpConfig();
  const onDisk = JSON.parse(JSON.stringify(exported)) as typeof exported;
  const contracts = mcpContractsFor({
    manifest: parseCustomToolsFile(onDisk.manifest),
    overrides: parseOverridesFile(onDisk.overrides),
    sync: false,
    source: true,
    uploads: false,
  });

  return { manifest: contracts.stored.manifest, warnings: exported.warnings };
};

const sorted = (names: Iterable<string>): string[] => [...names].sort();
const blockNames = (manifest: BlokToolManifest): string[] => sorted(manifest.blocks.map(block => block.name));
const inlineNames = (manifest: BlokToolManifest): string[] => sorted(manifest.inlineTools.map(tool => tool.name));

describe('editor.agent.mcpConfig()', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    editors.splice(0).forEach(editor => editor.destroy());
    document.body.innerHTML = '';
  });

  it('serves only the blocks and inline tools the editor has', async () => {
    const editor = await createEditor({ tools: { paragraph: Paragraph, header: Header } });
    const { manifest, warnings } = await servedBy(editor);

    expect(blockNames(manifest)).toEqual(['header', 'paragraph']);
    expect(inlineNames(manifest)).toEqual(['convertTo']);
    expect(warnings).toEqual([]);
  });

  it('hides nothing when the editor has every built-in tool', async () => {
    const editor = await createEditor({ tools: builtInEditorTools() });
    const exported = await editor.agent.mcpConfig();
    const { manifest, warnings } = await servedBy(editor);

    expect(blockNames(manifest)).toEqual(sorted(Object.keys(BLOCK_CLASSES)));
    expect(inlineNames(manifest)).toEqual(sorted(['convertTo', ...Object.keys(INLINE_CLASSES)]));
    expect(exported.manifest.blocks).toEqual([]);
    expect(Object.values(exported.overrides).some(entry => entry.hidden === true)).toBe(false);
    expect(warnings).toEqual([]);
  });

  it('adds the host blocks and inline tools to what blok-mcp serves', async () => {
    const editor = await createEditor({
      tools: { paragraph: Paragraph, note: Note, plain: Plain, kbd: { class: Kbd } },
    });
    const exported = await editor.agent.mcpConfig();
    const { manifest } = await servedBy(editor);

    expect(blockNames(manifest)).toEqual(['note', 'paragraph', 'plain']);
    expect(inlineNames(manifest)).toEqual(['convertTo', 'kbd']);
    expect(manifest.blocks.find(block => block.name === 'note')?.summary).toBe('A note.');
    // The shape test/unit/mcp/custom-inline-tools.test.ts proves keeps the mark on a write.
    expect(exported.manifest.inlineTools).toEqual([{ name: 'kbd', title: 'Keyboard', sanitize: { kbd: { 'data-key': true } } }]);
  });

  it('warns about an inline tool whose marks blok-mcp would erase', async () => {
    const editor = await createEditor({ tools: { paragraph: Paragraph, fancy: { class: Fancy } } });
    const { manifest, warnings } = await servedBy(editor);

    expect(warnings.some(warning => warning.includes('"fancy"') && warning.includes('erase'))).toBe(true);
    expect(inlineNames(manifest)).toEqual(['convertTo']);
  });

  it('warns about a built-in block registered under another name', async () => {
    const editor = await createEditor({ tools: { paragraph: Paragraph, heading: Header } });
    const { manifest, warnings } = await servedBy(editor);

    expect(warnings.some(warning => warning.includes('"heading"') && warning.includes('"header"'))).toBe(true);
    expect(blockNames(manifest)).toEqual(['heading', 'paragraph']);
  });

  it('serves a host class registered under a built-in name as the host tool', async () => {
    const editor = await createEditor({ tools: { paragraph: Paragraph, image: Note } });
    const { manifest } = await servedBy(editor);

    expect(manifest.blocks.find(block => block.name === 'image')?.summary).toBe('A note.');
  });

  it('does not hide a host block named like a built-in inline tool the editor lacks', async () => {
    const editor = await createEditor({ tools: { paragraph: Paragraph, bold: Note } });
    const { manifest } = await servedBy(editor);

    expect(blockNames(manifest)).toEqual(['bold', 'paragraph']);
  });

  it('leaves out the editor\'s own internal inline tools', async () => {
    const editor = await createEditor({
      tools: { paragraph: Paragraph },
      agent: { assistant: { model: () => Promise.resolve({ content: [], stop_reason: 'end_turn' }) } },
    });
    const exported = await editor.agent.mcpConfig();

    expect(exported.manifest.inlineTools).toBeUndefined();
    expect(exported.warnings).toEqual([]);
  });

  it('keeps the agent.overrides from the editor config', async () => {
    const editor = await createEditor({
      tools: { paragraph: Paragraph, header: Header },
      agent: { overrides: { header: { guidance: 'Use level 2.' }, paragraph: { hiddenActions: ['x'] } } },
    });
    const exported = await editor.agent.mcpConfig();
    const { manifest } = await servedBy(editor);

    expect(exported.overrides.header).toEqual({ guidance: 'Use level 2.' });
    expect(exported.overrides.paragraph).toEqual({ hiddenActions: ['x'] });
    expect(manifest.blocks.find(block => block.name === 'header')?.guidance).toContain('Use level 2.');
  });
});
