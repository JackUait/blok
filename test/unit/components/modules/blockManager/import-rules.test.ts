import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { asChangeBatch } from '../../../../../src/components/events/ChangeBatch';
import { BoldInlineTool } from '../../../../../src/components/inline-tools/inline-tool-bold';
import { LinkInlineTool } from '../../../../../src/components/inline-tools/inline-tool-link';
import { MarkerInlineTool } from '../../../../../src/components/inline-tools/inline-tool-marker';
import { prepareImportString } from '../../../../../src/components/modules/blockManager/block-mutation';
import { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { ToolsCollection } from '../../../../../src/components/tools/collection';
import type { InlineToolAdapter } from '../../../../../src/components/tools/inline';
import { Callout, Code, Header, List, Paragraph, Quote, Toggle } from '../../../../../src/tools';
import type { SanitizerConfig } from '../../../../../types';

type AdapterOptions = ConstructorParameters<typeof BlockToolAdapter>[0];

const INLINE = { bold: BoldInlineTool, link: LinkInlineTool, marker: MarkerInlineTool };

const adapterOf = (constructable: unknown, inline: Record<string, unknown> = INLINE): BlockToolAdapter => {
  const adapter = new BlockToolAdapter({
    name: 'tool',
    constructable,
    config: { config: {} },
    api: {},
    isDefault: false,
    isInternal: false,
  } as unknown as AdapterOptions);

  adapter.inlineTools = new ToolsCollection(Object.entries(inline).map(([name, tool]) => (
    [name, { sanitizeConfig: Reflect.get(Object(tool), 'sanitize') } as unknown as InlineToolAdapter]
  )));

  return adapter;
};

/** A tool with one rich field and an import function, so its rules are flattened. */
const toolWith = (rules: SanitizerConfig): BlockToolAdapter => adapterOf(
  { sanitize: { text: rules }, conversionConfig: { export: 'text', import: (text: string) => ({ text }) } },
  {}
);

const inBatch = <T>(work: () => T): Promise<T> => asChangeBatch({ emit: () => undefined }, async () => work());

const HOSTILE = [
  'plain text',
  'a &amp; b &lt;script&gt;',
  '<script>alert(1)</script>after',
  '<img src="x" onerror="alert(1)">',
  '<b onclick="alert(1)">bold <i onmouseover="alert(1)">both</i></b>',
  '<a href="javascript:alert(1)">link</a>',
  '<a href=" java&#x73;cript:alert(1)" target="_blank">link</a>',
  '<a href="https://example.com" onfocus="alert(1)" autofocus>link</a>',
  '<a data-blok-page-id="p1" href="javascript:alert(1)">Old name</a>',
  '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a><script>alert(1)</script></svg>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<b><i><a href="https://example.com"><mark style="color: red; position: fixed">deep</mark></a></i></b>',
  '<mark style="background-color: #ff0; width: 100px" onclick="x()">one</mark><mark>two</mark>',
  '<form><input name="nodeName"><b>x</b></form>',
  '<template><img src=x onerror=alert(1)></template>',
  '<b>unclosed <i>tags',
];

const { entries } = JSON.parse(gunzipSync(readFileSync(
  path.join(__dirname, '../../../../fixtures/html-cleaner/golden.json.gz')
)).toString('utf8')) as { entries: Array<{ input: string }> };
/** Every 40th short input: all 14,000 take minutes for each tool. */
const TEXTS = [...HOSTILE, ...[...new Set(entries.map(({ input }) => input))].filter((input, index) => index % 40 === 0 && input.length < 2000)];

const TOOLS = { paragraph: Paragraph, header: Header, list: List, quote: Quote, toggle: Toggle, callout: Callout, code: Code };

describe('the rules a turn-into cleans text with', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('are worked out once for many blocks', async () => {
    const readsFor = async (count: number): Promise<number> => {
      const reads = { count: 0 };
      const rules = new Proxy<SanitizerConfig>({ b: true, a: { href: true } }, {
        ownKeys: (target) => {
          reads.count++;

          return Reflect.ownKeys(target);
        },
      });
      const source = toolWith({ b: true });
      const target = {
        name: 'target',
        sanitizeConfig: { text: rules },
        conversionConfig: { import: (text: string) => ({ text }) },
      } as unknown as BlockToolAdapter;

      const globalRules: SanitizerConfig = {};

      await inBatch(() => Array.from({ length: count }, () => prepareImportString('<b>x</b>', source, target, globalRules)));

      return reads.count;
    };
    const once = await readsFor(1);

    expect(once).toBeGreaterThan(0);
    expect(await readsFor(100)).toBe(once);
  });

  it.each(Object.entries(TOOLS))('give the same text for many blocks as for one: %s', async (_name, tool) => {
    const source = adapterOf(Paragraph);

    for (const globalRules of [undefined, {}, { b: true, a: { href: true }, mark: false } as SanitizerConfig]) {
      const alone = TEXTS.map((text) => prepareImportString(text, source, adapterOf(tool), globalRules));
      const target = adapterOf(tool);

      expect(await inBatch(() => TEXTS.map((text) => prepareImportString(text, source, target, globalRules)))).toEqual(alone);
    }
  }, 60_000);

  it('drop what can run from every block, not only the first', async () => {
    const source = adapterOf(Paragraph);
    const target = adapterOf(List);
    const cleaned = await inBatch(() => [...HOSTILE, ...HOSTILE].map((text) => prepareImportString(text, source, target, {})));

    for (const html of cleaned) {
      const root = document.createElement('div');

      root.innerHTML = html;
      const attributes = [...root.querySelectorAll('*')].flatMap((element) => [...element.attributes]);

      expect(root.querySelector('script, iframe, img, style, template')).toBeNull();
      expect(attributes.filter(({ name, value }) => name.startsWith('on') || /^\s*javascript:/i.test(value))).toEqual([]);
    }
  });

  it('ask a function rule again for each element', async () => {
    const rule = vi.fn((element: Element): Record<string, boolean> => (element.getAttribute('title') === 'keep' ? { title: true } : {}));
    const target = toolWith({ mark: rule });
    const source = toolWith({ b: true });
    const texts = ['<mark title="keep">a</mark>', '<mark title="drop">b</mark>', '<mark title="keep">c</mark>'];

    expect(await inBatch(() => texts.map((text) => prepareImportString(text, source, target, {}))))
      .toEqual(['<mark title="keep">a</mark>', '<mark>b</mark>', '<mark title="keep">c</mark>']);
    expect(rule).toHaveBeenCalledTimes(3);
  });

  it('are not shared by two tools, two editors or two global configs', async () => {
    const source = toolWith({ b: true });
    const bold = toolWith({ b: {} });
    const italic = toolWith({ i: {} });
    const text = '<b>b</b><i>i</i>';
    const run = (target: BlockToolAdapter, globalRules: SanitizerConfig = {}): string => prepareImportString(text, source, target, globalRules);

    expect(await inBatch(() => [
      run(bold), run(italic), run(bold), run(bold, { u: true }), run(bold), run(italic, { u: true }),
    ])).toEqual(['<b>b</b>i', 'b<i>i</i>', '<b>b</b>i', 'bi', '<b>b</b>i', 'bi']);
  });

  it('follow a change of the inline tools within one batch, and a change of the config between two', async () => {
    const source = toolWith({ b: true });
    const target = adapterOf({ conversionConfig: { export: 'text', import: (text: string) => ({ text }) } }, { bold: { sanitize: { b: {} } } });
    const globalRules: SanitizerConfig = {};
    const run = (): string => prepareImportString('<b>b</b><i>i</i>', source, target, globalRules);

    expect(await inBatch(() => {
      const before = run();

      target.inlineTools = new ToolsCollection([['italic', { sanitizeConfig: { i: {} } } as unknown as InlineToolAdapter]]);
      target.invalidateSanitizeCache();

      return [before, run()];
    })).toEqual(['<b>b</b>i', 'b<i>i</i>']);

    Object.assign(globalRules, { u: true });
    expect(await inBatch(run)).toBe('bi');
  });
});
