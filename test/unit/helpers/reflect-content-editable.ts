/** jsdom keeps contentEditable as a plain property; a browser reflects it to the attribute the editor queries. */
export const reflectContentEditable = (): (() => void) => {
  const kept = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');

  Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
    configurable: true,
    get(this: HTMLElement): string {
      return this.getAttribute('contenteditable') ?? 'inherit';
    },
    set(this: HTMLElement, value: string) {
      this.setAttribute('contenteditable', String(value));
    },
  });

  return () => {
    if (kept === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'contentEditable', kept);
    }
  };
};
