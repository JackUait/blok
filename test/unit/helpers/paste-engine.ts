/**
 * The editor loads its paste pipeline on the first paste. Load it before a
 * paste whose test waits a fixed time, so the wait covers the paste and not
 * the load. The cold first paste has its own tests.
 */
export const loadPasteEngine = async (): Promise<void> => {
  await Promise.all([
    import('../../../src/components/modules/paste/engine'),
    // The pipeline loads this on the first pasted Markdown.
    import('../../../src/markdown/index'),
  ]);
};
