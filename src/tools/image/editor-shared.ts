/**
 * What the image block and its editor both use. The build gives this file a
 * chunk of its own (scripts/vite-plugin-split-icons.mjs). Without it these
 * modules sit in the tool's chunk, the editor imports that chunk, and an app
 * that imports only Paragraph loads the Image tool.
 */
export * from './adjust';
export * from './error-state';
export * from './image-view';
export * from './markup/render';
