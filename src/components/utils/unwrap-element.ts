/**
 * Replaces an element with its own children. An element with no parent stays.
 * @param element - element to unwrap
 */
export const unwrapElement = (element: Element): void => {
  const parent = element.parentNode;

  if (parent === null) {
    return;
  }

  while (element.firstChild !== null) {
    parent.insertBefore(element.firstChild, element);
  }

  parent.removeChild(element);
};
