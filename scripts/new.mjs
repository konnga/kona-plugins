import { cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { identity } from './catalog.mjs'

const templates = new Map([
  ['plugin', 'word-count'], ['skill', 'review-diff'], ['mcp', 'docs'],
  ['theme', 'harbor'], ['a2ui', 'build-report'], ['bot-template', 'code-review'],
])
const [kind, location, ...rest] = process.argv.slice(2)
const parts = location?.split('/')
if (!templates.has(kind) || parts?.length !== 2 || rest.length) {
  console.error('Usage: npm run new -- <plugin|skill|mcp|theme|a2ui|bot-template> <publisher>/<slug>')
  process.exit(1)
}
const [owner, slug] = parts
const id = identity(owner, slug)
const template = templates.get(kind)
const source = fileURLToPath(new URL('../examples/demo/' + template, import.meta.url))
const namespace = join('extensions', owner)
const dest = join(namespace, slug)
for (const dir of ['extensions', namespace]) {
  const info = lstatSync(dir, { throwIfNoEntry: false })
  if (!info) mkdirSync(dir)
  else if (!info.isDirectory()) throw new Error('Expected directory: ' + dir)
}
mkdirSync(dest) // Never overwrite a contribution.
for (const file of readdirSync(source)) {
  cpSync(join(source, file), join(dest, file), { recursive: true, force: false, errorOnExist: true })
}
if (kind === 'plugin' || kind === 'bot-template') {
  const file = join(dest, kind === 'plugin' ? 'kona-plugin.json' : 'bot-template.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  manifest.id = id
  if (kind === 'plugin') manifest.contributes.agentTools.alias = id.replace(/[.-]/g, '_').replace(/^[0-9]/, 'p$&').slice(0, 32)
  writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n')
} else if (kind === 'skill') {
  const file = join(dest, 'SKILL.md')
  const content = readFileSync(file, 'utf8').replace('name: ' + template, 'name: ' + slug)
  writeFileSync(file, content)
}
console.log('Created ' + dest + '. Replace sample content, then run npm run check.')
