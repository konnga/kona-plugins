import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { catalog } from './catalog.mjs'

const preview = catalog('examples', { allowReservedOwners: true, allowPlaceholderDomains: true })
const officialExtensions = JSON.parse(readFileSync(new URL('../official-extensions.json', import.meta.url), 'utf8'))
const registry = catalog('extensions', { officialExtensions })
console.log('Validated %d examples, %d contributions', preview.entries.length, registry.entries.length)
if (process.argv.includes('--build')) {
  mkdirSync('dist', { recursive: true })
  for (const [name, value] of Object.entries({ registry, examples: preview })) {
    writeFileSync('dist/' + name + '.json', JSON.stringify(value, null, 2) + '\n')
  }
}
