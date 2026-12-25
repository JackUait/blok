/**
 * The order to put restored blocks back in: a block before any block recorded
 * right after it, else as recorded. Of blocks that wait for each other, the
 * first recorded goes first.
 * @param recorded - where each block sat, by id
 */
export const putBackOrder = (recorded: ReadonlyMap<string, { afterId: string | null }>): string[] => {
  const ids = [...recorded.keys()];
  const places = new Map(ids.map((id, index) => [id, index]));
  /** Indices of the blocks recorded right after each block. */
  const waiting = new Map<number, number[]>();
  /** Indices of the blocks that wait for nothing, lowest first. */
  const ready: number[] = [];
  const isDone = ids.map(() => false);
  const first = { left: 0 };

  ids.forEach((id, index) => {
    const afterId = recorded.get(id)?.afterId ?? null;
    const after = afterId === null ? undefined : places.get(afterId);

    if (after === undefined) {
      ready.push(index);
    } else {
      waiting.set(after, [...waiting.get(after) ?? [], index]);
    }
  });

  return ids.map(() => {
    while (isDone[first.left]) {
      first.left++;
    }

    const index = ready.shift() ?? first.left;

    isDone[index] = true;
    (waiting.get(index) ?? []).filter((next) => !isDone[next]).forEach((next) => {
      const slot = ready.findIndex((other) => other > next);

      ready.splice(slot === -1 ? ready.length : slot, 0, next);
    });

    return ids[index];
  });
};
