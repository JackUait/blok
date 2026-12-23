/**
 * Whether a batch of DOM changes can bring in an element that matches
 * `selector`: it holds an attribute change, or an added subtree with a match.
 * Lets a whole-editor observer skip its scan while the editor has no match.
 * @param records - one MutationObserver batch; its attributeFilter must hold only attributes the selector reads
 * @param selector - what the scan looks for
 */
export const mayAddMatch = (records: readonly MutationRecord[], selector: string): boolean => records.some((record) => {
  if (record.type === 'attributes') {
    return true;
  }

  for (const node of record.addedNodes) {
    if (node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null)) {
      return true;
    }
  }

  return false;
});
