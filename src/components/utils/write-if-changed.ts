/**
 * DOM writes that skip a value already there. The browser reports an equal
 * write as a change, restyles the element and commits a frame of the page.
 */

export const setAttributeIfChanged = (element: Element, name: string, value: string): void => {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
};

export const setStyleIfChanged = (element: HTMLElement | SVGElement, property: string, value: string): void => {
  if (element.style.getPropertyValue(property) !== value) {
    element.style.setProperty(property, value);
  }
};
