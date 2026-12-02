import { Blob as NodeBlob } from "node:buffer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getHighlighter, SUPPORTED_LANGUAGES } from "./CodeBlock";

// CodeBlock.test.tsx mocks shiki, and CodeBlock falls back to plain text on any
// highlighter error. So only a real highlighter run notices a shiki bump that
// drops a grammar or theme, or stops colouring tokens.
const THEMES = ["vitesse-dark", "one-light"] as const;
const SCRIPT = 'const answer = "forty-two"; // note\nif (answer) { call(1); }';
const MARKUP = '<div class="note"><b>hi</b></div>';
const sampleFor = (lang: string): string => (lang === "html" || lang === "vue" ? MARKUP : SCRIPT);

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

  it("loads every supported language and both themes", async () => {
    const highlighter = await getHighlighter();

    expect(highlighter.getLoadedLanguages()).toEqual(expect.arrayContaining([...SUPPORTED_LANGUAGES]));
    expect(highlighter.getLoadedThemes()).toEqual(expect.arrayContaining([...THEMES]));
  });

  it.each(SUPPORTED_LANGUAGES.flatMap((lang) => THEMES.map((theme) => [lang, theme] as const)))(
    "colours %s tokens in %s and gives the block a background",
    async (lang, theme) => {
      const html = (await getHighlighter()).codeToHtml(sampleFor(lang), { lang, theme });
      const colours = new Set([...html.matchAll(/<span style="color:\s*(#[0-9a-fA-F]+)/g)].map((m) => m[1]));

      expect(html).toMatch(/^<pre class="shiki[^"]*" style="[^"]*background-color:/);
      expect(colours.size).toBeGreaterThan(1);
    },
  );
});
