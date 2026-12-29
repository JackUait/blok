import { describe, it, expect } from 'vitest';
import { NAV_LINKS } from './constants';

describe('constants', () => {
  describe('NAV_LINKS', () => {
    it('should be an array of navigation links', () => {
      expect(Array.isArray(NAV_LINKS)).toBe(true);
    });

    it('should have at least 4 links', () => {
      expect(NAV_LINKS.length).toBeGreaterThanOrEqual(4);
    });

    it('should have a Docs link', () => {
      const docsLink = NAV_LINKS.find((link) => link.label === 'Docs');
      expect(docsLink).toBeDefined();
      expect(docsLink?.href).toBe('/docs');
    });

    // The page keeps its /demo address; the menu calls it the editor.
    it('orders the top bar tabs Docs, Editor, Articles, Migration, Changelog', () => {
      expect(NAV_LINKS.map((link) => link.label)).toEqual(['Docs', 'Editor', 'Articles', 'Migration', 'Roadmap', 'Changelog']);
    });

    it('should have an Editor link to the demo page', () => {
      const editorLink = NAV_LINKS.find((link) => link.label === 'Editor');
      expect(editorLink).toBeDefined();
      expect(editorLink?.href).toBe('/demo');
      expect(NAV_LINKS.some((link) => link.label === 'Demo')).toBe(false);
    });

    it('should have a Migration link', () => {
      const migrationLink = NAV_LINKS.find((link) => link.label === 'Migration');
      expect(migrationLink).toBeDefined();
      expect(migrationLink?.href).toBe('/migration');
    });

    // Presets and Server are pages of the docs now, reached from its sidebar.
    it('should not list Presets or Server in the header', () => {
      expect(NAV_LINKS.some((link) => link.label === 'Presets' || link.href === '/presets')).toBe(false);
      expect(NAV_LINKS.some((link) => link.label === 'Server' || link.href === '/server')).toBe(false);
    });

    it('should not include a GitHub link (lives as a nav icon instead)', () => {
      const githubLink = NAV_LINKS.find((link) => link.label === 'GitHub');
      expect(githubLink).toBeUndefined();
    });

    it('should have all required properties on each link', () => {
      NAV_LINKS.forEach((link) => {
        expect(link).toHaveProperty('href');
        expect(link).toHaveProperty('label');
        expect(typeof link.href).toBe('string');
        expect(typeof link.label).toBe('string');
      });
    });

    it('should not have empty labels', () => {
      NAV_LINKS.forEach((link) => {
        expect(link.label.trim().length).toBeGreaterThan(0);
      });
    });

    it('should not have empty hrefs', () => {
      NAV_LINKS.forEach((link) => {
        expect(link.href.trim().length).toBeGreaterThan(0);
      });
    });

    it('should not include integrations or recipes links', () => {
      const hrefs = NAV_LINKS.map((link) => link.href);
      expect(hrefs).not.toContain('/integrations');
      expect(hrefs).not.toContain('/recipes');
    });
  });
});
