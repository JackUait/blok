/** Reading a signal in an effect is what subscribes to it. This takes the values nobody needs. */
export const follow = (..._signals: unknown[]): void => undefined;
