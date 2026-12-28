import type * as Engine from './engine';
import type * as Markdown from '../../../markdown/index';

const loaded = { markdown: false };

/** The paste pipeline. */
export const importEngine = (): Promise<typeof Engine> => import('./engine');

/** The Markdown converter. The pipeline asks for it in the middle of a paste of plain text. */
export const importMarkdown = async (): Promise<typeof Markdown> => {
  const code = await import('../../../markdown/index');

  loaded.markdown = true;

  return code;
};

/** Whether {@link importMarkdown} has loaded the converter, so a paste does not wait for it. */
export const isMarkdownLoaded = (): boolean => loaded.markdown;
