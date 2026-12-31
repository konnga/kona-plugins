// Run with Node from a trusted Kona checkout that has tsx installed.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const source = pathToFileURL(resolve('packages/shared/src/plugins.ts'))
const { pluginManifestSchema } = await import(source.href)
const schema = pluginManifestSchema.toJSONSchema({ target: 'draft-7', io: 'input' })
writeFileSync(new URL('../schemas/kona-plugin.schema.json', import.meta.url), JSON.stringify(schema, null, 2) + '\n')
