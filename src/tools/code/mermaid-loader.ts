import type mermaidType from 'mermaid';

import { pageTheme, type PageTheme } from './page-theme';

const state = {
  mermaidPromise: null as Promise<typeof mermaidType> | null,
  /** The theme Mermaid was last set up with. */
  theme: null as PageTheme | null,
};

async function loadMermaid(): Promise<typeof mermaidType> {
  if (!state.mermaidPromise) {
    state.mermaidPromise = import('mermaid').then((mod) => mod.default);
  }

  const mermaid = await state.mermaidPromise;

  const theme = pageTheme();

  if (state.theme !== theme) {
    state.theme = theme;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme === 'dark' ? 'dark' : 'default' });
  }

  return mermaid;
}

/**
 * Render a Mermaid diagram string to SVG. Lazy-loads Mermaid on first call.
 */
export async function renderMermaid(code: string): Promise<string> {
  try {
    const mermaid = await loadMermaid();

    const parseResult = await mermaid.parse(code, { suppressErrors: true });

    if (parseResult === false) {
      return '<span class="text-red-500 text-sm">Invalid Mermaid syntax</span>';
    }

    const id = `mermaid-${crypto.randomUUID()}`;
    const result = await mermaid.render(id, code);

    return result.svg;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const escaped = message
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    return `<span class="text-red-500 text-sm">${escaped}</span>`;
  }
}
