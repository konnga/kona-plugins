import { mkdirSync, writeFileSync } from 'node:fs'
import { catalog } from './catalog.mjs'

const preview = catalog('examples', { allowReservedOwners: true, allowPlaceholderDomains: true })
const registry = catalog('extensions')
console.log('Validated %d examples, %d contributions', preview.entries.length, registry.entries.length)
if (process.argv.includes('--build')) {
  mkdirSync('dist', { recursive: true })
  for (const [name, value] of Object.entries({ registry, examples: preview })) {
    writeFileSync('dist/' + name + '.json', JSON.stringify(value, null, 2) + '\n')
  }
}
