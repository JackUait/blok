import { useCallback, useRef, type ForwardedRef, type RefCallback, type RefObject } from 'react';

const NOTHING_TO_DETACH = (): void => undefined;

/** Hands `node` to a host ref and returns what undoes it. */
const attachRef = <T>(ref: ForwardedRef<T>, node: T): (() => void) => {
  if (typeof ref === 'function') {
    const cleanup: unknown = ref(node);

    // React 19: a ref that returns a cleanup is never called with null.
    return typeof cleanup === 'function'
      ? (): void => {
        Reflect.apply(cleanup, undefined, []);
      }
      : (): void => {
        ref(null);
      };
  }

  if (ref === null) {
    return NOTHING_TO_DETACH;
  }

  const target = ref;

  target.current = node;

  return (): void => {
    target.current = null;
  };
};

/**
 * One callback ref for a component's own ref and the one its host forwarded.
 * Its identity changes only with the host ref, so a stable host ref is attached once.
 * It returns nothing itself: React 18 warns about a ref that returns a function.
 * @param own - the component's own ref
 * @param forwarded - the host's ref
 */
export const useMergedRef = <T>(own: RefObject<T | null>, forwarded: ForwardedRef<T>): RefCallback<T> => {
  const detachRef = useRef<() => void>(NOTHING_TO_DETACH);

  return useCallback((node: T | null): void => {
    const target = own;

    target.current = node;
    detachRef.current();
    detachRef.current = node === null ? NOTHING_TO_DETACH : attachRef(forwarded, node);
  }, [own, forwarded]);
};
