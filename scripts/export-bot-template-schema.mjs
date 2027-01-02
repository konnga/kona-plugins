// Run from a trusted Kona checkout; the schema has one source in @kona/shared.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { botTemplateSchema } = await import(pathToFileURL(resolve('packages/shared/src/bot-template.ts')).href)
writeFileSync(new URL('../schemas/bot-template.schema.json', import.meta.url), JSON.stringify(botTemplateSchema.toJSONSchema({ target: 'draft-7', io: 'input' }), null, 2) + '\n')
