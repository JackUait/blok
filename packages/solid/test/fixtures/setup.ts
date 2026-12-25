import { afterEach, expect } from 'vitest';
import { takeDiagnostics } from './diagnostics';

// Registered first, so it runs after the cleanup of the test file.
afterEach(() => {
  expect(takeDiagnostics(), 'Solid found a mistake').toEqual([]);
});
