/**
 * The root element of a mounted component. Vue types it as `any`.
 * @param wrapper - the result of `mount`
 */
export const rootOf = (wrapper: { element: unknown }): Element => {
  if (!(wrapper.element instanceof Element)) {
    throw new Error('The component has no root element');
  }

  return wrapper.element;
};
