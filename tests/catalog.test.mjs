import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { catalog } from '../scripts/catalog.mjs'

const EXAMPLE_OPTS = { allowReservedOwners: true, allowPlaceholderDomains: true }

test('official production content requires the reviewed ID and kind; scaffolding still rejects reserved owners', t => {
  const officialExtensions = JSON.parse(readFileSync('official-extensions.json', 'utf8'))
  const contributions = temp(t)
  cpSync('extensions/kona/developer', join(contributions, 'kona/developer'), { recursive: true })
  const registry = catalog(contributions, { officialExtensions })
  const item = registry.entries.find(entry => entry.id === 'kona.developer')
  assert.equal(item?.kind, 'bot-template')
  assert.ok(item.files['bot-template.json'])
  assert.throws(() => catalog(contributions), /reserved/)
  assert.throws(() => catalog(contributions, { officialExtensions: { 'kona.developer': 'skill' } }), /type must match/)
  const cwd = temp(t)
  const result = spawnSync(process.execPath, [resolve('scripts/new.mjs'), 'bot-template', 'kona/developer'], { cwd, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
})

function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'kona-catalog-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

function fixture(t) {
  const dir = temp(t)
  cpSync('examples', dir, { recursive: true })
  return dir
}

function edit(dir, file, mutate) {
  const path = join(dir, 'demo', file)
  const data = JSON.parse(readFileSync(path, 'utf8'))
  mutate(data)
  writeFileSync(path, JSON.stringify(data))
}

test('all templates scaffold valid entries after replacing placeholder MCP domain, refusing duplicates, reserved owners, and path escapes', t => {
  const cwd = temp(t)
  const run = (...args) => spawnSync(process.execPath, [resolve('scripts/new.mjs'), ...args], { cwd, encoding: 'utf8' })
  const kinds = ['a2ui', 'bot-template', 'mcp', 'plugin', 'skill', 'theme']
  for (const kind of kinds) {
    const result = run(kind, 'alice/my-' + kind)
    assert.equal(result.status, 0, result.stderr)
  }
  const root = join(cwd, 'extensions')
  // Untouched MCP template still has docs.example.org and must be rejected in production mode.
  assert.throws(() => catalog(root), /RFC 2606 example domains/)
  const mcpPath = join(root, 'alice/my-mcp/mcp.json')
  const mcpData = JSON.parse(readFileSync(mcpPath, 'utf8'))
  mcpData.url = 'https://mcp.alice-dev.io/v1'
  writeFileSync(mcpPath, JSON.stringify(mcpData, null, 2))

  const before = catalog(root)
  assert.deepEqual(before.entries.map(item => item.kind), kinds)
  assert.notEqual(run('plugin', 'alice/my-skill').status, 0)
  assert.notEqual(run('theme', 'kona/official-theme').status, 0)
  assert.notEqual(run('skill', 'konnga/official-skill').status, 0)
  assert.notEqual(run('skill', '../escape').status, 0)
  assert.deepEqual(catalog(root), before)
})

test('indexing hashes original bytes without executing plugin code, and supports local lib/*.mjs + bundled skills', t => {
  const dir = fixture(t)
  const before = catalog(dir, EXAMPLE_OPTS)
  mkdirSync(join(dir, 'demo/word-count/lib'), { recursive: true })
  writeFileSync(join(dir, 'demo/word-count/lib/tokenize.mjs'), 'import { Buffer } from "node:buffer"; export const count = s => Buffer.byteLength(s)\n')
  writeFileSync(join(dir, 'demo/word-count/index.mjs'), 'import { count } from "./lib/tokenize.mjs"; throw new Error("must never be loaded"); export default { activate() { return count } }\n')
  mkdirSync(join(dir, 'demo/word-count/skills/word-tips'), { recursive: true })
  writeFileSync(join(dir, 'demo/word-count/skills/word-tips/SKILL.md'), '---\nname: word-tips\ndescription: 字数统计辅助说明\n---\n\n使用字数统计工具核对输出长度。\n')
  edit(dir, 'word-count/kona-plugin.json', d => { d.contributes.skills = ['skills/word-tips'] })

  const after = catalog(dir, EXAMPLE_OPTS)
  const pluginEntry = after.entries.find(e => e.kind === 'plugin')
  assert.notDeepEqual(before.entries.find(e => e.kind === 'plugin').files, pluginEntry.files)
  assert.ok(pluginEntry.files['lib/tokenize.mjs'])
  assert.ok(pluginEntry.files['skills/word-tips/SKILL.md'])
  assert.deepEqual(catalog(dir, EXAMPLE_OPTS), after)

  // Unreferenced lib file must still be rejected.
  writeFileSync(join(dir, 'demo/word-count/lib/unused.mjs'), 'export const dead = 1\n')
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Unexpected file: lib\/unused\.mjs/)
})

test('rejects bare package imports such as @kona/plugin-sdk in community index.mjs', t => {
  const dir = fixture(t)
  writeFileSync(join(dir, 'demo/word-count/index.mjs'), 'import { definePlugin } from "@kona/plugin-sdk"\nexport default definePlugin({ activate() {} })\n')
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Bare or remote import "@kona\/plugin-sdk"/)
})

test('module scanner handles multi-line import/export and ignores comments and strings', t => {
  const dir = fixture(t)
  mkdirSync(join(dir, 'demo/word-count/lib'), { recursive: true })
  writeFileSync(join(dir, 'demo/word-count/lib/tokenize.mjs'), 'export const count = s => s.length\n')
  writeFileSync(join(dir, 'demo/word-count/index.mjs'), [
    '// import(notDynamic)',
    '/* import { fake } from "not-a-package" */',
    'const sample = "import(alsoNotDynamic)"',
    'export {',
    '  count,',
    '} from "./lib/tokenize.mjs"',
    'import {',
    '  count as countAgain,',
    '} from "./lib/tokenize.mjs"',
    'export default { activate() { return [sample, countAgain] } }',
    '',
  ].join('\n'))
  const built = catalog(dir, EXAMPLE_OPTS)
  assert.ok(built.entries.find(e => e.kind === 'plugin').files['lib/tokenize.mjs'])

  writeFileSync(join(dir, 'demo/word-count/index.mjs'), 'import {\n  definePlugin,\n} from "@kona/plugin-sdk"\nexport default definePlugin({ activate() {} })\n')
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Bare or remote import "@kona\/plugin-sdk"/)

  writeFileSync(join(dir, 'demo/word-count/index.mjs'), 'import"@kona/plugin-sdk"\nexport default { activate() {} }\n')
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Bare or remote import "@kona\/plugin-sdk"/)
})

test('long SKILL.md descriptions up to 1024 chars truncate cleanly to 240-char catalog summary', t => {
  const dir = fixture(t)
  const desc = 'a'.repeat(600)
  writeFileSync(join(dir, 'demo/review-diff/SKILL.md'), `---\nname: review-diff\ndescription: ${desc}\nmetadata:\n  version: "0.1.0"\n---\n\nReview carefully.\n`)
  const entry = catalog(dir, EXAMPLE_OPTS).entries.find(e => e.kind === 'skill')
  assert.equal(entry.summary.length, 240)
  assert.ok(entry.summary.endsWith('…'))

  writeFileSync(join(dir, 'demo/review-diff/SKILL.md'), `---\nname: review-diff\ndescription: ${'b'.repeat(1025)}\nmetadata:\n  version: "0.1.0"\n---\n\nReview carefully.\n`)
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Invalid Skill description/)
})

test('theme supports optional syntax palette', t => {
  const dir = fixture(t)
  edit(dir, 'harbor/theme.json', d => {
    d.light.syntax = { keyword: '#7c3aed', string: '#0f766e', number: '#b45309', function: '#1d4ed8' }
    d.dark.syntax = { keyword: '#c084fc', string: '#5eead4', number: '#fbbf24', function: '#60a5fa' }
  })
  const built = catalog(dir, EXAMPLE_OPTS)
  assert.ok(built.entries.find(e => e.kind === 'theme'))
})

test('Bot templates reject local state, unknown fields and mismatched identity', t => {
  for (const change of [{ projectIds: ['private'] }, { primary: { agentId: 'codex', model: 'paid' } }, { instructions: ' ' }, { name: ' ' }, { id: 'alice.other' }]) {
    const dir = fixture(t)
    edit(dir, 'code-review/bot-template.json', data => Object.assign(data, change))
    assert.throws(() => catalog(dir, EXAMPLE_OPTS), /bot-template.json|match publisher/)
  }
})

test('plugin networkHosts allowlist and optional i18n are emitted in catalog output', t => {
  const dir = fixture(t)
  edit(dir, 'word-count/kona-plugin.json', d => {
    d.permissions.push('network')
    d.networkHosts = ['api.github.com']
    d.i18n = { 'zh-CN': { name: '字数统计', summary: '统计文本字数' } }
  })
  const built = catalog(dir, EXAMPLE_OPTS)
  const entry = built.entries.find(e => e.kind === 'plugin')
  assert.deepEqual(entry.networkHosts, ['api.github.com'])
  assert.deepEqual(entry.i18n, { 'zh-CN': { name: '字数统计', summary: '统计文本字数' } })
})

for (const [label, file, mutate, pattern] of [
  ['plugin ID mismatch', 'word-count/kona-plugin.json', d => { d.id = 'other.plugin' }, /Plugin id/],
  ['plugin entry escape', 'word-count/kona-plugin.json', d => { d.runtime.entry = '../index.mjs' }, /index.mjs/],
  ['undeclared permission', 'word-count/kona-plugin.json', d => { d.permissions = [] }, /mcp:contribute/],
  ['network permission without networkHosts', 'word-count/kona-plugin.json', d => { d.permissions.push('network') }, /networkHosts allowlist/],
  ['empty networkHosts with network permission', 'word-count/kona-plugin.json', d => { d.permissions.push('network'); d.networkHosts = [] }, /networkHosts allowlist/],
  ['networkHosts without network permission', 'word-count/kona-plugin.json', d => { d.networkHosts = ['api.github.com'] }, /requires the "network" permission/],
  ['networkHosts with localhost', 'word-count/kona-plugin.json', d => { d.permissions.push('network'); d.networkHosts = ['localhost'] }, /pattern|public DNS/],
  ['networkHosts with IP literal', 'word-count/kona-plugin.json', d => { d.permissions.push('network'); d.networkHosts = ['127.0.0.1'] }, /public DNS/],
  ['networkHosts with home.arpa', 'word-count/kona-plugin.json', d => { d.permissions.push('network'); d.networkHosts = ['intranet.home.arpa'] }, /special-use domains/],
  ['secret defaults', 'word-count/kona-plugin.json', d => { d.settings = [{ key: 'token', type: 'secret', label: 'Token', defaultValue: 'x' }] }, /Secret/],
  ['official github alias', 'word-count/kona-plugin.json', d => { d.contributes.agentTools.alias = 'github' }, /reserved for Kona/],
  ['reserved kona alias', 'word-count/kona-plugin.json', d => { d.contributes.agentTools.alias = 'kona' }, /reserved for Kona built-in/],
  ['reserved kona_ prefix alias', 'word-count/kona-plugin.json', d => { d.contributes.agentTools.alias = 'kona_custom' }, /reserved for Kona built-in/],
  ['local MCP service', 'docs/mcp.json', d => { d.url = 'https://127.0.0.1/mcp' }, /public DNS/],
  ['intranet home.arpa MCP service', 'docs/mcp.json', d => { d.url = 'https://box.home.arpa/mcp' }, /special-use domains/],
  ['custom port MCP service', 'docs/mcp.json', d => { d.url = 'https://mcp.alice.io:8443/mcp' }, /default port/],
  ['MCP credentials', 'docs/mcp.json', d => { d.url = 'https://user:pass@example.org/mcp' }, /pattern/],
  ['MCP command', 'docs/mcp.json', d => { d.command = 'exec' }, /additional properties/],
  ['low foreground contrast', 'harbor/theme.json', d => { d.dark.foreground = d.dark.background }, /foreground contrast/],
  ['low accent contrast', 'harbor/theme.json', d => { d.light.accent = '#f0f7f7' }, /accent contrast/],
  ['invalid version', 'harbor/theme.json', d => { d.version = 'latest' }, /SemVer/],
  ['unsupported component', 'build-report/a2ui.json', d => { d.messages[1].updateComponents.components[0].component = 'WebView' }, /oneOf|allowed values/],
  ['mismatched component field', 'build-report/a2ui.json', d => { d.messages[1].updateComponents.components[0] = { id: 'root', component: 'Card', text: 'wrong' } }, /oneOf|required/],
  ['mixed surfaces', 'build-report/a2ui.json', d => { d.messages[0].createSurface.surfaceId = 'new' }, /surfaceId/],
  ['component cycle', 'build-report/a2ui.json', d => { d.messages[1].updateComponents.components[0].child = 'root' }, /repeated/],
]) {
  test('rejects ' + label, t => {
    const dir = fixture(t)
    edit(dir, file, mutate)
    assert.throws(() => catalog(dir, EXAMPLE_OPTS), pattern)
  })
}

test('rejects malformed skill metadata', t => {
  const dir = fixture(t)
  writeFileSync(join(dir, 'demo/review-diff/SKILL.md'), '---\nname: wrong\n---\nBody')
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Skill name/)
})

test('rejects a symlink before reading its target', t => {
  const dir = fixture(t)
  symlinkSync('missing', join(dir, 'demo/docs/README.md'))
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /Links/)
})

test('manual card inputs must reference distinct Text nodes and never allow expressions', t => {
  const dir = fixture(t)
  edit(dir, 'build-report/a2ui.json', data => { data.inputs = [{ nodeId: 'title', label: '标题' }] })
  assert.ok(catalog(dir, EXAMPLE_OPTS).entries.find(entry => entry.kind === 'a2ui'))
  for (const inputs of [[{ nodeId: 'root', label: '错误目标' }], [{ nodeId: 'title', label: ' ' }], [{ nodeId: 'missing', label: '缺失' }], [{ nodeId: 'title', label: '标题' }, { nodeId: 'title', label: '重复' }], [{ nodeId: 'title', label: '标题', expression: 'readFile()' }]]) {
    edit(dir, 'build-report/a2ui.json', data => { data.inputs = inputs })
    assert.throws(() => catalog(dir, EXAMPLE_OPTS))
  }
})

test('official SkillBuddy UI is indexed statically and cannot grant renderer loading to community plugins', t => {
  const officialExtensions = JSON.parse(readFileSync('official-extensions.json', 'utf8'))
  const item = catalog('extensions', { officialExtensions }).entries.find(entry => entry.id === 'kona.skillbuddy')
  assert.equal(item.kind, 'plugin')
  assert.ok(item.files['ui.mjs'])
  assert.ok(item.files['ui.css'])
  for (const mutate of [data => { data.ui.apiVersion = 2 }, data => { data.permissions = [] }]) {
    const dir = temp(t)
    cpSync('extensions/kona/skillbuddy', join(dir, 'kona/skillbuddy'), { recursive: true })
    const path = join(dir, 'kona/skillbuddy/kona-plugin.json')
    const data = JSON.parse(readFileSync(path, 'utf8')); mutate(data); writeFileSync(path, JSON.stringify(data))
    assert.throws(() => catalog(dir, { officialExtensions }), /API v1|ui:workspace/)
  }
  const dir = fixture(t)
  edit(dir, 'word-count/kona-plugin.json', data => {
    data.ui = { apiVersion: 1, entry: 'ui.mjs', styles: ['ui.css'] }
    data.permissions.push('ui:workspace')
  })
  assert.throws(() => catalog(dir, EXAMPLE_OPTS), /restricted to reviewed/)
})

test('all seven official plugins are independently indexed and providers cannot claim desktop UI', t => {
  const officialExtensions = JSON.parse(readFileSync('official-extensions.json', 'utf8'))
  const entries = catalog('extensions', { officialExtensions }).entries.filter(entry => entry.kind === 'plugin')
  assert.deepEqual(entries.map(entry => entry.id).sort(), ['feishu', 'figma', 'github', 'relay', 'sentry', 'skillbuddy', 'vercel'].map(name => 'kona.' + name))
  for (const item of entries) assert.ok(item.files['index.mjs'])
  for (const mutate of [
    data => { data.ui = { apiVersion: 1, entry: 'ui.mjs', styles: ['ui.css'] } },
    data => { data.permissions.push('ui:workspace') },
  ]) {
    const root = temp(t)
    cpSync('extensions/kona/figma', join(root, 'kona/figma'), { recursive: true })
    const path = join(root, 'kona/figma/kona-plugin.json')
    const data = JSON.parse(readFileSync(path, 'utf8')); mutate(data); writeFileSync(path, JSON.stringify(data))
    assert.throws(() => catalog(root, { officialExtensions }), /restricted|reviewed official UI/)
  }
})
