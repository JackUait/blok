import { isHttpUrl } from '../../../tools/link/registry';
import type { PageConfig } from '../../../tools/page/types';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { HostAnswers } from './host-answers';

const pageConfig = (tools: BlokModules['Tools'] | undefined) =>
  tools?.blockTools.get('page')?.settings as PageConfig | undefined;

/**
 * The page a pasted URL links to, asked of the page tool's `pageIdFromHref`.
 * Only the host names the page: a pasted link can never pick the id itself.
 * @param tools - the editor's tools
 * @param url - the pasted URL
 */
export const pastedPageId = (tools: BlokModules['Tools'] | undefined, url: string): string | undefined => {
  const page = pageConfig(tools);

  if (page?.pageIdFromHref === undefined || !isHttpUrl(url)) {
    return undefined;
  }

  try {
    const pageId = page.pageIdFromHref(new URL(url.trim(), document.baseURI).href);

    return typeof pageId === 'string' && pageId !== '' ? pageId : undefined;
  } catch {
    return undefined;
  }
};

/** A page link pasted with its visible text. */
export interface PastedPageLink {
  href: string;
  text: string;
}

const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

const isUrlText = (text: string, href: string): boolean => {
  const shown = withoutTrailingSlash(text);

  if (shown === withoutTrailingSlash(href.trim())) {
    return true;
  }

  try {
    return shown === withoutTrailingSlash(new URL(href.trim(), document.baseURI).href);
  } catch {
    return false;
  }
};

/**
 * The page whose title decides whether a pasted link becomes its mention.
 * @param tools - the editor's tools
 * @param link - the pasted link
 * @returns undefined when no title is needed to decide
 */
export const pageToAskAbout = (tools: BlokModules['Tools'] | undefined, { href, text }: PastedPageLink): string | undefined => {
  const shown = text.trim();

  return shown === '' || isUrlText(shown, href) ? undefined : pastedPageId(tools, href);
};

/**
 * Decides which pasted links become page mentions: only a link whose text is
 * the page's title (as the host resolves it now) or the URL itself. Any other
 * text is the user's own words, so that link stays a link.
 * @param tools - the editor's tools
 * @param links - the pasted links
 * @param answers - what the host said before, for this paste
 * @returns the page id for each link that becomes a mention, else undefined
 */
export const pastedPageMentions = async (
  tools: BlokModules['Tools'] | undefined,
  links: readonly PastedPageLink[],
  answers = new HostAnswers(pageConfig(tools))
): Promise<Array<string | undefined>> =>
  Promise.all(links.map(async ({ href, text }) => {
    const pageId = pastedPageId(tools, href);
    const shown = text.trim();

    if (pageId === undefined || shown === '') {
      return undefined;
    }

    if (isUrlText(shown, href)) {
      return pageId;
    }

    const title = (await answers.ask(pageId))?.title;

    return typeof title === 'string' && title.trim() === shown ? pageId : undefined;
  }));
