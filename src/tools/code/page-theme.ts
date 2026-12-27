export type PageTheme = 'light' | 'dark';

/** Same rule Blok's ThemeManager follows: the attribute wins, else the OS. */
export function pageTheme(): PageTheme {
  const attr = document.documentElement.getAttribute('data-blok-theme');

  if (attr === 'dark' || attr === 'light') {
    return attr;
  }

  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Runs `run` each time the page turns dark or light.
 * @returns a stop; without it the observer keeps `run` alive
 */
export function watchPageTheme(run: () => void): () => void {
  const state = { theme: pageTheme() };
  const check = (): void => {
    const theme = pageTheme();

    if (theme !== state.theme) {
      state.theme = theme;
      run();
    }
  };
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check);
  const scheme = globalThis.matchMedia?.('(prefers-color-scheme: dark)');

  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-blok-theme'] });
  scheme?.addEventListener?.('change', check);

  return () => {
    observer?.disconnect();
    scheme?.removeEventListener?.('change', check);
  };
}
