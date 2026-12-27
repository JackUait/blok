/**
 * Calls `visit` once with every tool class in a `tools` config, including tools
 * they bring along through `provides` or `companionTools`.
 */
export const eachToolClass = (tools: unknown, visit: (toolClass: (...args: never[]) => unknown) => void): void => {
  const seen = new Set<unknown>();

  const step = (entry: unknown): void => {
    const toolClass: unknown = typeof entry === 'object' && entry !== null ? (entry as { class?: unknown }).class : entry;

    if (typeof toolClass !== 'function' || seen.has(toolClass)) {
      return;
    }
    seen.add(toolClass);
    visit(toolClass as (...args: never[]) => unknown);

    const linked = toolClass as { provides?: unknown; companionTools?: unknown };

    [linked.provides, linked.companionTools].forEach((map) => {
      if (typeof map === 'object' && map !== null) {
        Object.values(map).forEach(step);
      }
    });
  };

  if (typeof tools === 'object' && tools !== null) {
    Object.values(tools).forEach(step);
  }
};
