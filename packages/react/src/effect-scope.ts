/**
 * Marks calls into core made from a React effect. React cannot flush there, so
 * a block that core calls back must not use `flushSync`.
 */
const scope = { depth: 0 };

export const isInsideReactEffect = (): boolean => scope.depth > 0;

export const insideReactEffect = <T>(run: () => T): T => {
  scope.depth += 1;

  try {
    return run();
  } finally {
    scope.depth -= 1;
  }
};
