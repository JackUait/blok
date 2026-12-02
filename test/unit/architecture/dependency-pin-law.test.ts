import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'

const root = resolve(__dirname, '../../..')

interface PackageManifest {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  resolutions?: Record<string, string>
}

const readManifest = (path: string): PackageManifest => JSON.parse(readFileSync(path, 'utf8')) as PackageManifest

const manifest = readManifest(resolve(root, 'package.json'))
const directPins: Record<string, string> = { ...manifest.devDependencies, ...manifest.dependencies }

// "glob@^13.0.0" -> "glob", "mermaid/katex" -> "katex", "@scope/a/@scope/b@^1" -> "@scope/b"
const resolutionTarget = (key: string): string => {
  const last = key.match(/(?:@[^/]+\/)?[^/@]+(?:@[^/]*)?$/)?.[0] ?? key

  return last.replace(/(.)@.*$/, '$1')
}

interface LockEdge {
  parent: string
  name: string
  range: string
}

// "@scope/pkg@npm:1.2.3" -> "@scope/pkg"
const identOf = (descriptor: string): string => descriptor.replace(/^(@?[^@]+)@.*$/, '$1')

// The lock keeps each dependency's own range, not the forced one, so a
// selector matches when some lock entry still asks for that range.
const readLockEdges = (lockPath: string): LockEdge[] =>
  readFileSync(lockPath, 'utf8')
    .split('\n\n')
    .flatMap((block) => {
      const resolution = /^ {2}resolution: "(.+)"$/m.exec(block)?.[1]
      const dependencies = /^ {2}dependencies:\n((?: {4}.+\n?)+)/m.exec(block)?.[1]

      if (resolution === undefined || dependencies === undefined) {
        return []
      }

      return dependencies.trimEnd().split('\n').map((line) => {
        const [, name, range] = /^ {4}"?([^":]+)"?: "?([^"]+)"?$/.exec(line) ?? []

        return { parent: identOf(resolution), name, range }
      })
    })

// "a/b@^1" -> { parent: "a", name: "b", range: "npm:^1" }; yarn adds "npm:" to bare ranges.
const parseSelector = (key: string): { parent?: string; name: string; range?: string } => {
  const target = key.match(/(?:@[^/]+\/)?[^/@]+(?:@[^/]*)?$/)?.[0] ?? key
  const parentPart = key.slice(0, key.length - target.length).replace(/\/$/, '')
  const name = resolutionTarget(target)
  const range = target.length > name.length ? target.slice(name.length + 1) : undefined

  return {
    parent: parentPart === '' ? undefined : resolutionTarget(parentPart),
    name,
    range: range === undefined || range.includes(':') ? range : `npm:${range}`,
  }
}

const matchingEdges = (key: string, edges: LockEdge[]): LockEdge[] => {
  const selector = parseSelector(key)

  return edges.filter((edge) =>
    edge.name === selector.name &&
    (selector.range === undefined || edge.range === selector.range) &&
    (selector.parent === undefined || edge.parent === selector.parent)
  )
}

const findDeadResolutions = (resolutions: Record<string, string>, edges: LockEdge[]): string[] =>
  Object.keys(resolutions).filter((key) => matchingEdges(key, edges).length === 0)

// Every matched range already asks for the forced version, so the
// resolution only holds the package back when its dependents move on.
const findNoOpResolutions = (resolutions: Record<string, string>, edges: LockEdge[]): string[] =>
  Object.entries(resolutions)
    .filter(([key, value]) => {
      const matches = matchingEdges(key, edges)

      return matches.length > 0 && matches.every((edge) => edge.range === `npm:${value}`)
    })
    .map(([key]) => key)

describe('dependency pin law', () => {
  // A resolution whose selector matches no range in the lock forces nothing.
  // It hides that the reason expired, and Dependabot never removes it.
  it.each(['package.json', 'docs/package.json'])('has no dead resolutions in %s', (manifestPath) => {
    const resolutions = readManifest(resolve(root, manifestPath)).resolutions ?? {}
    const edges = readLockEdges(resolve(root, manifestPath.replace('package.json', 'yarn.lock')))

    expect(findDeadResolutions(resolutions, edges)).toEqual([])
  })

  it.each(['package.json', 'docs/package.json'])('has no resolutions that only repeat a dependent\'s own pin in %s', (manifestPath) => {
    const resolutions = readManifest(resolve(root, manifestPath)).resolutions ?? {}
    const edges = readLockEdges(resolve(root, manifestPath.replace('package.json', 'yarn.lock')))

    expect(findNoOpResolutions(resolutions, edges)).toEqual([])
  })

  it('parses resolution selectors the way yarn reads them', () => {
    expect(parseSelector('qs')).toEqual({ parent: undefined, name: 'qs', range: undefined })
    expect(parseSelector('glob@^13.0.0')).toEqual({ parent: undefined, name: 'glob', range: 'npm:^13.0.0' })
    expect(parseSelector('mermaid/katex')).toEqual({ parent: 'mermaid', name: 'katex', range: undefined })
    expect(parseSelector('@a/b@^1/@c/d@npm:~2')).toEqual({ parent: '@a/b', name: '@c/d', range: 'npm:~2' })
  })

  it('reports a selector that no lock range asks for', () => {
    const edges: LockEdge[] = [
      { parent: 'cacache', name: 'glob', range: 'npm:^13.0.0' },
      { parent: 'mermaid', name: 'katex', range: 'npm:^0.18.0' },
    ]

    expect(findDeadResolutions({
      'glob@^13.0.0': '14.0.6',
      'glob@^12.0.0': '14.0.6',
      'mermaid/katex': '0.18.10',
      'serve/katex': '0.18.10',
      'katex': '0.18.10',
    }, edges)).toEqual(['glob@^12.0.0', 'serve/katex'])
  })

  it('reports a resolution that forces the version its dependent already pins', () => {
    const edges: LockEdge[] = [
      { parent: 'serve', name: 'compression', range: 'npm:1.8.2' },
      { parent: 'typed-rest-client', name: 'qs', range: 'npm:6.15.1' },
    ]

    expect(findNoOpResolutions({
      'serve/compression': '1.8.2',
      'qs': '^6.16.1',
    }, edges)).toEqual(['serve/compression'])
  })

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
