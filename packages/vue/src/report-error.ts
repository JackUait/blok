import type { AppContext, ComponentPublicInstance } from 'vue';

/**
 * Reports an error the adapter keeps from spreading, as Vue would: to
 * `app.config.errorHandler`, or to the console when the app has none.
 * @param error - what was thrown
 * @param appContext - the app the component belongs to
 * @param component - the component that threw
 * @param info - where Vue caught it
 */
export const reportError = (
  error: unknown,
  appContext: AppContext | undefined,
  component: ComponentPublicInstance | null = null,
  info = ''
): void => {
  const handler = appContext?.config.errorHandler;

  if (typeof handler !== 'function') {
    console.error(error);

    return;
  }

  // A handler that throws would undo the isolation.
  try {
    handler(error, component, info);
  } catch (handlerError) {
    console.error(handlerError);
  }
};
