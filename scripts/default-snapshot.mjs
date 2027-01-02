import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Each package owns one receipt; rebuilding one must preserve every other package.
export function syncDefaultPackage(output, host) {
  const manifest = JSON.parse(readFileSync(join(output, 'kona-plugin.json'), 'utf8'))
  const destination = resolve(host, 'resources/default-plugins')
  mkdirSync(destination, { recursive: true })
  const files = {}
  function visit(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix + entry.name
      if (entry.isDirectory()) visit(join(dir, entry.name), path + '/')
      else if (entry.isFile()) files[path] = createHash('sha256').update(readFileSync(join(dir, entry.name))).digest('hex')
      else throw new Error('Unexpected package entry: ' + path)
    }
  }
  visit(output)
  const releasePath = join(destination, 'release.json')
  const releases = existsSync(releasePath) ? JSON.parse(readFileSync(releasePath, 'utf8')) : {}
  const target = join(destination, manifest.id)
  rmSync(target, { recursive: true, force: true })
  cpSync(output, target, { recursive: true })
  releases[manifest.id] = { version: manifest.version, files }
  writeFileSync(releasePath + '.tmp', JSON.stringify(Object.fromEntries(Object.entries(releases).sort()), null, 2) + '\n')
  renameSync(releasePath + '.tmp', releasePath)
  console.log('Synced %s v%s', manifest.id, manifest.version)
}
