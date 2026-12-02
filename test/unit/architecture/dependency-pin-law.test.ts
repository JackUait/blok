import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'

const root = resolve(__dirname, '../../..')

interface PackageManifest {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  resolutions?: Record<string, string>
}

const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as PackageManifest
const directPins: Record<string, string> = { ...manifest.devDependencies, ...manifest.dependencies }

// "glob@^13.0.0" -> "glob", "mermaid/katex" -> "katex", "@scope/a/@scope/b@^1" -> "@scope/b"
const resolutionTarget = (key: string): string => {
  const last = key.match(/(?:@[^/]+\/)?[^/@]+(?:@[^/]*)?$/)?.[0] ?? key

  return last.replace(/(.)@.*$/, '$1')
}

describe('dependency pin law', () => {
  // Dependabot moves the direct pin but never `resolutions`, so a forced
  // transitive copy silently stays on the old (maybe vulnerable) version.
  it('forces every directly pinned package to its direct pin in resolutions', () => {
    const drift = Object.entries(manifest.resolutions ?? {})
      .filter(([key, value]) => /^\d+\.\d+\.\d+$/.test(value) && /^\d+\.\d+\.\d+$/.test(directPins[resolutionTarget(key)] ?? ''))
      .filter(([key, value]) => directPins[resolutionTarget(key)] !== value)
      .map(([key, value]) => `${key}: ${value} (direct pin ${directPins[resolutionTarget(key)]})`)

    expect(drift).toEqual([])
  })
})
