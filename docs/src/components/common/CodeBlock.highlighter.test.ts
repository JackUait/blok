import { Blob as NodeBlob } from "node:buffer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getHighlighter, SUPPORTED_LANGUAGES } from "./CodeBlock";

// CodeBlock.test.tsx mocks shiki, and CodeBlock falls back to plain text on any
// highlighter error. So only a real highlighter run notices a shiki bump that
// drops a grammar or theme, or stops colouring tokens.
const THEME = "blocks";
const SCRIPT = 'const answer = "forty-two"; // note\nif (answer) { call(1); }';
const MARKUP = '<div class="note"><b>hi</b></div>';
const sampleFor = (lang: string): string => (["html", "svelte", "vue"].includes(lang) ? MARKUP : SCRIPT);

describe("CodeBlock with the real shiki highlighter", () => {
  // shiki 4.6 inflates its inlined wasm with Blob.stream(), which jsdom's Blob
  // lacks. Browsers and Node have it.
  const jsdomBlob = globalThis.Blob;
  beforeAll(() => {
    globalThis.Blob = NodeBlob as unknown as typeof Blob;
  });
  afterAll(() => {
    globalThis.Blob = jsdomBlob;
  });

  it("loads every supported language and the theme", async () => {
    const highlighter = await getHighlighter();

    expect(highlighter.getLoadedLanguages()).toEqual(expect.arrayContaining([...SUPPORTED_LANGUAGES]));
    expect(highlighter.getLoadedThemes()).toEqual(expect.arrayContaining([THEME]));
  });

  // The colors are CSS variables that blocks-docs.css sets, so one render fits both page themes.
  it.each([...SUPPORTED_LANGUAGES])("marks %s tokens with more than one color variable", async (lang) => {
    const html = (await getHighlighter()).codeToHtml(sampleFor(lang), { lang, theme: THEME });
    const colours = new Set([...html.matchAll(/<span style="color:\s*(var\(--shiki-[a-z-]+\))/g)].map((m) => m[1]));

    expect(html).toMatch(/^<pre class="shiki[^"]*" style="[^"]*background-color:var\(--shiki-background\)/);
    expect(colours.size).toBeGreaterThan(1);
  });
});
