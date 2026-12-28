/**
 * Puts everything an element holds into `wrapper`, and `wrapper` into the element.
 * @param element - keeps its place, with `wrapper` as its only child
 * @param wrapper - an element that is not on the page
 */
export const wrapContents = (element: Element, wrapper: Element): void => {
  while (element.firstChild !== null) {
    wrapper.appendChild(element.firstChild);
  }

  element.appendChild(wrapper);
};
