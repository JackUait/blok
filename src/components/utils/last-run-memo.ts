/**
 * Remembers pure work on texts from one run to the next. A text the last run
 * did not meet is forgotten, so it never holds more than one document.
 */
export class LastRunMemo<Value> {
  private previous = new Map<unknown, Map<string, Value>>();
  private current = new Map<unknown, Map<string, Value>>();

  /**
   * @param group - what the answer depends on besides the text, compared by identity
   * @param text - the input
   * @param make - gives the answer; must depend on nothing else
   */
  public get(group: unknown, text: string, make: () => Value): Value {
    const known = this.current.get(group) ?? new Map<string, Value>();
    const here = known.get(text);

    if (here !== undefined) {
      return here;
    }

    const value = this.previous.get(group)?.get(text) ?? make();

    known.set(text, value);
    this.current.set(group, known);

    return value;
  }

  /** Ends a run. */
  public endRun(): void {
    this.previous = this.current;
    this.current = new Map();
  }
}
