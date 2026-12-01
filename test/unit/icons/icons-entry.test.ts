import { describe, it, expect } from 'vitest'

import * as iconsEntry from '../../../src/icons'
import * as iconsSource from '../../../src/components/icons'

/**
 * The `@bloklabs/core/icons` subpath exists so a third-party block author can
 * reuse the exact SVG constants the first-party tools use for their toolbox and
 * settings UI — without copying SVG markup. The public entry (`src/icons`) must
 * therefore re-export the full icon module verbatim.
 */
describe('@bloklabs/core/icons public entry', () => {
  it('re-exports every symbol from the internal icon module', () => {
    expect(Object.keys(iconsEntry).sort()).toEqual(Object.keys(iconsSource).sort())
  })

  it('exposes the icon SVG string constants used by first-party tools', () => {
    const entry = iconsEntry as Record<string, unknown>
    for (const name of ['IconText20', 'IconQuote20', 'IconListBulleted20', 'IconH120', 'IconImage20']) {
      expect(typeof entry[name], `${name} should be an exported SVG string`).toBe('string')
      expect((entry[name] as string).length).toBeGreaterThan(0)
    }
  })

  it('no longer exports the icons nothing draws', () => {
    const removed = [
      'InsertAbove', 'InsertBelow', 'InsertLeft', 'InsertRight',
      'EmojiBall', 'EmojiBowl', 'EmojiGamepad', 'EmojiGlobe', 'EmojiHearts', 'EmojiSprout', 'EmojiUtensils', 'EmojiWink',
      'CheckboxFilled', 'Crop', 'Heading', 'List', 'MultiSelect', 'Placement',
    ].flatMap((name) => [`Icon${name}`, `Icon${name}16`])

    expect(Object.keys(iconsEntry).filter((name) => removed.includes(name))).toEqual([])
  })

  it('names every drawing by its grid, 20 or 16, and pairs each 20 with a 16', () => {
    const names = Object.keys(iconsEntry).filter((name) => name.startsWith('Icon'))
    const unsized = names.filter((name) => !/(20|16)$/.test(name))
    const unpaired = names
      .filter((name) => name.endsWith('20'))
      .filter((name) => !names.includes(name.replace(/20$/, '16')))

    expect(unsized).toEqual([])
    expect(unpaired).toEqual([])
    expect(names).toContain('IconPaintRoller20')
    expect(names).not.toContain('IconPaint' + 'Roller')
  })
})
