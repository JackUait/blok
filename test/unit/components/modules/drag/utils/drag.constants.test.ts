/**
 * Tests for drag.constants utilities
 */

import { describe, it, expect } from 'vitest';
import * as constantsModule from '../../../../../../src/components/modules/drag/utils/drag.constants';

describe('drag.constants', () => {
  describe('DRAG_CONFIG', () => {
    it('should have correct default values', () => {
      expect(constantsModule.DRAG_CONFIG).not.toHaveProperty('previewOffsetX');
      expect(constantsModule.DRAG_CONFIG).not.toHaveProperty('previewOffsetY');
      expect(constantsModule.DRAG_CONFIG.dragThreshold).toBe(6);
      expect(constantsModule.DRAG_CONFIG.autoScrollZone).toBe(50);
      expect(constantsModule.DRAG_CONFIG.autoScrollSpeed).toBe(10);
      expect(constantsModule.DRAG_CONFIG.announcementThrottleMs).toBe(300);
      expect(constantsModule.DRAG_CONFIG.leftDropZone).toBe(50);
    });

    it('keeps the line band 27px out of the block box: Notion\'s walks flip between 25 and 28px out', () => {
      expect(constantsModule.DRAG_CONFIG.sideLineReach).toBe(27);
    });

    it('should be readonly (as const)', () => {
      // Note: 'as const' makes TypeScript enforce readonly, but at runtime
      // the object is still mutable. This test documents the current behavior.
      // In a future refactor, we could use Object.freeze() if we need true runtime immutability.
      const originalThreshold = constantsModule.DRAG_CONFIG.dragThreshold;
      // @ts-expect-error - Testing readonly nature (TypeScript error expected)
      constantsModule.DRAG_CONFIG.dragThreshold = 10;
      // The assignment doesn't throw at runtime (JavaScript limitation)
      // but TypeScript will flag it as an error
      expect(constantsModule.DRAG_CONFIG.dragThreshold).toBe(10);
      // Restore original value for other tests
      Object.defineProperty(constantsModule.DRAG_CONFIG, 'dragThreshold', {
        value: originalThreshold,
        writable: true,
        configurable: true,
      });
    });
  });

  describe('PREVIEW_STYLES', () => {
    it('content should use dynamic max-w-blok-content to respond to width mode changes', () => {
      expect(constantsModule.PREVIEW_STYLES.content).toContain('max-w-blok-content');
      expect(constantsModule.PREVIEW_STYLES.content).not.toContain('max-w-content');
    });
  });

  describe('hasPassedThreshold', () => {
    it('should return false when distance is below default threshold', () => {
      expect(constantsModule.hasPassedThreshold(0, 0, 2, 2)).toBe(false); // distance ~2.8
      expect(constantsModule.hasPassedThreshold(100, 100, 103, 103)).toBe(false); // distance ~4.2
    });

    it('starts only past 6px, as Notion does', () => {
      expect(constantsModule.hasPassedThreshold(0, 0, 6, 0)).toBe(false); // distance = 6
      expect(constantsModule.hasPassedThreshold(0, 0, 5, 0)).toBe(false); // distance = 5
      expect(constantsModule.hasPassedThreshold(0, 0, 7, 0)).toBe(true); // distance = 7
      expect(constantsModule.hasPassedThreshold(100, 100, 110, 110)).toBe(true); // distance ~14.14
    });

    it('should accept custom threshold', () => {
      expect(constantsModule.hasPassedThreshold(0, 0, 2, 2, 5)).toBe(false);
      expect(constantsModule.hasPassedThreshold(0, 0, 2, 2, 2)).toBe(true);
      expect(constantsModule.hasPassedThreshold(0, 0, 10, 10, 20)).toBe(false);
      expect(constantsModule.hasPassedThreshold(0, 0, 10, 0, 10)).toBe(false);
    });

    it('should handle negative distances correctly', () => {
      expect(constantsModule.hasPassedThreshold(100, 100, 95, 95)).toBe(true); // distance ~7.1
      expect(constantsModule.hasPassedThreshold(100, 100, 98, 98)).toBe(false); // distance ~2.8
    });

    it('should handle zero distance', () => {
      expect(constantsModule.hasPassedThreshold(0, 0, 0, 0)).toBe(false);
    });
  });
});
