import { disposePrismStyles } from './prism-applier';

/** Everything that shows token colors now. They all share one stylesheet on the page. */
const users = new Set<WeakKey>();

/**
 * Keep the token colors on the page until `releasePrismStyles` gets the same user.
 * @param user - the block or the open view that shows the colors
 */
export const retainPrismStyles = (user: WeakKey): void => {
  users.add(user);
};

/**
 * Take the token colors off the page once nobody shows them. One that never
 * retained them does nothing here, so it cannot take them from the rest.
 * @param user - what `retainPrismStyles` got
 */
export const releasePrismStyles = (user: WeakKey): void => {
  if (users.delete(user) && users.size === 0) {
    disposePrismStyles();
  }
};
