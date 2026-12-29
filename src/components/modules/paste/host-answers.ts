import type { PageConfig, PageInfo } from '../../../tools/page/types';

/**
 * What the host says of the pages one paste names. Each page is asked for
 * once, so an answer that came before the paste may land is there at once
 * when the pipeline asks again.
 */
export class HostAnswers {
  /** Pages in the document when the paste was made. The paste itself may delete the last mention of one. */
  public readonly live = new Set<string>();

  private readonly asked = new Map<string, Promise<PageInfo | undefined>>();
  private readonly answered = new Set<string>();

  constructor(private readonly page: PageConfig | undefined) {}

  /** The page as the host knows it, or undefined when it does not or grants no access. */
  public ask(pageId: string): Promise<PageInfo | undefined> {
    const before = this.asked.get(pageId);

    if (before !== undefined) {
      return before;
    }

    const answer = Promise.resolve()
      .then(() => this.page?.resolve?.(pageId))
      .then((info) => (info === null || info === undefined || info.access === 'none' ? undefined : info))
      .catch((): undefined => undefined);

    this.asked.set(pageId, answer);
    void answer.then(() => this.answered.add(pageId));

    return answer;
  }

  /** Whether {@link ask} has nothing to wait for. */
  public has(pageId: string): boolean {
    return this.page?.resolve === undefined || this.answered.has(pageId);
  }
}
