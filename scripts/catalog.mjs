import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { isIP } from 'node:net'
import { posix, join } from 'node:path'
import Ajv from 'ajv'
import { parse } from 'yaml'
import semver from 'semver'

const ajv = new Ajv({ strict: true })
const manifests = new Map([['kona-plugin.json', 'plugin'], ['SKILL.md', 'skill'],
  ['mcp.json', 'mcp'], ['theme.json', 'theme'], ['a2ui.json', 'a2ui'], ['bot-template.json', 'bot-template']])
const RESERVED_OWNERS = new Set(['kona', 'konnga', 'demo', 'official', 'system', 'builtin'])
const SPECIAL_DOMAINS = [
  'localhost', 'local', 'internal', 'home.arpa', 'lan', 'corp', 'intranet',
  'test', 'invalid', 'nip.io', 'sslip.io', 'localtest.me', 'lvh.me',
]
const PLACEHOLDER_DOMAINS = ['example.com', 'example.org', 'example.net']
const REGEX_PRECEDING_KEYWORDS = new Set(['return', 'throw', 'case', 'typeof', 'void', 'delete', 'await', 'yield', 'in', 'of', 'instanceof', 'new', 'else', 'do'])

export function summarizeSkillDescription(raw) {
  const trimmed = raw.trim()
  if (trimmed.length <= 240) return trimmed
  let cut = 239
  const code = trimmed.charCodeAt(cut - 1)
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1
  return trimmed.slice(0, cut).trimEnd() + '…'
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$'
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9')
}

function canStartRegex(prev) {
  if (!prev) return true
  if (prev.type === 'punct') return prev.value !== ')' && prev.value !== ']'
  if (prev.type === 'ident') return REGEX_PRECEDING_KEYWORDS.has(prev.value)
  return false
}

function readStringLiteral(source, start, current) {
  const quote = source[start]
  let i = start + 1
  let value = ''
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\') {
      check(i + 1 < source.length, `Unterminated escape sequence in ${current}`)
      const next = source[i + 1]
      if (next === 'n') value += '\n'
      else if (next === 'r') value += '\r'
      else if (next === 't') value += '\t'
      else value += next
      i += 2
      continue
    }
    if (ch === quote) {
      return { token: { type: 'string', value }, next: i + 1 }
    }
    check(ch !== '\n' && ch !== '\r', `Unterminated string literal in ${current}`)
    value += ch
    i += 1
  }
  throw new Error(`Unterminated string literal in ${current}`)
}

function tokenizeJs(source, current, start = 0, stopAtClosingBrace = false) {
  const tokens = []
  let i = start
  let braceDepth = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      i += 1
      continue
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2
      while (i < source.length && source[i] !== '\n' && source[i] !== '\r') i += 1
      continue
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2)
      check(end >= 0, `Unterminated block comment in ${current}`)
      i = end + 2
      continue
    }
    if (ch === '\'' || ch === '"') {
      const { token, next } = readStringLiteral(source, i, current)
      tokens.push(token)
      i = next
      continue
    }
    if (ch === '`') {
      i += 1
      while (i < source.length) {
        const tch = source[i]
        if (tch === '\\') {
          i += 2
          continue
        }
        if (tch === '`') {
          i += 1
          break
        }
        if (tch === '$' && source[i + 1] === '{') {
          const inner = tokenizeJs(source, current, i + 2, true)
          tokens.push({ type: 'punct', value: '(' }, ...inner.tokens, { type: 'punct', value: ')' })
          i = inner.next
          continue
        }
        i += 1
      }
      tokens.push({ type: 'template' })
      continue
    }
    if (ch === '/' && canStartRegex(tokens.at(-1))) {
      i += 1
      let inClass = false
      while (i < source.length) {
        const rch = source[i]
        if (rch === '\\') {
          i += 2
          continue
        }
        if (rch === '[') {
          inClass = true
          i += 1
          continue
        }
        if (rch === ']') {
          inClass = false
          i += 1
          continue
        }
        if (rch === '/' && !inClass) {
          i += 1
          while (i < source.length && isIdentPart(source[i])) i += 1
          break
        }
        check(rch !== '\n' && rch !== '\r', `Unterminated regex literal in ${current}`)
        i += 1
      }
      tokens.push({ type: 'regex' })
      continue
    }
    if (isIdentStart(ch)) {
      let j = i + 1
      while (j < source.length && isIdentPart(source[j])) j += 1
      tokens.push({ type: 'ident', value: source.slice(i, j) })
      i = j
      continue
    }
    if (ch >= '0' && ch <= '9') {
      let j = i + 1
      while (j < source.length && (isIdentPart(source[j]) || source[j] === '.')) j += 1
      tokens.push({ type: 'number' })
      i = j
      continue
    }
    if (stopAtClosingBrace) {
      if (ch === '{') braceDepth += 1
      else if (ch === '}') {
        if (braceDepth === 0) return { tokens, next: i + 1 }
        braceDepth -= 1
      }
    }
    tokens.push({ type: 'punct', value: ch })
    i += 1
  }
  return { tokens, next: i }
}

function extractModuleSpecifiers(source, current) {
  const { tokens } = tokenizeJs(source, current)
  const specifiers = []
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]
    const prev = i > 0 ? tokens[i - 1] : null
    if (tok.type !== 'ident' || (prev?.type === 'punct' && prev.value === '.')) continue

    if (tok.value === 'import') {
      const next = tokens[i + 1]
      if (!next) continue
      if (next.type === 'punct' && next.value === '.') continue // import.meta
      if (next.type === 'punct' && next.value === '(') {
        let depth = 1
        let j = i + 2
        while (j < tokens.length && depth > 0) {
          const inner = tokens[j]
          if (inner.type === 'punct' && inner.value === '(') depth += 1
          else if (inner.type === 'punct' && inner.value === ')') depth -= 1
          j += 1
        }
        check(depth === 0, `Unterminated dynamic import in ${current}`)
        const argTokens = tokens.slice(i + 2, j - 1)
        const literal = argTokens.length === 1 && argTokens[0].type === 'string'
        check(literal, `Dynamic import in ${current} must use a static string literal`)
        specifiers.push(argTokens[0].value)
        continue
      }
      if (next.type === 'string') {
        specifiers.push(next.value)
        continue
      }
      // Binding static import: import x from '...', import { a, b } from '...', import * as ns from '...'
      let j = i + 1
      let braceDepth = 0
      while (j < tokens.length) {
        const cur = tokens[j]
        if (cur.type === 'punct' && cur.value === '{') braceDepth += 1
        else if (cur.type === 'punct' && cur.value === '}') braceDepth = Math.max(0, braceDepth - 1)
        else if (braceDepth === 0 && cur.type === 'punct' && cur.value === ';') break
        else if (braceDepth === 0 && cur.type === 'ident' && cur.value === 'from') {
          const target = tokens[j + 1]
          check(target?.type === 'string', `Invalid import statement in ${current}`)
          specifiers.push(target.value)
          i = j + 1
          break
        }
        j += 1
      }
      continue
    }

    if (tok.value === 'export') {
      const next = tokens[i + 1]
      if (!next) continue
      if (next.type === 'punct' && next.value === '*') {
        let j = i + 2
        if (tokens[j]?.type === 'ident' && tokens[j].value === 'as' && tokens[j + 1]?.type === 'ident') {
          j += 2
        }
        if (tokens[j]?.type === 'ident' && tokens[j].value === 'from') {
          const target = tokens[j + 1]
          check(target?.type === 'string', `Invalid export statement in ${current}`)
          specifiers.push(target.value)
          i = j + 1
        }
        continue
      }
      if (next.type === 'punct' && next.value === '{') {
        let depth = 1
        let j = i + 2
        while (j < tokens.length && depth > 0) {
          const inner = tokens[j]
          if (inner.type === 'punct' && inner.value === '{') depth += 1
          else if (inner.type === 'punct' && inner.value === '}') depth -= 1
          j += 1
        }
        if (depth === 0 && tokens[j]?.type === 'ident' && tokens[j].value === 'from') {
          const target = tokens[j + 1]
          check(target?.type === 'string', `Invalid export statement in ${current}`)
          specifiers.push(target.value)
          i = j + 1
        }
      }
    }
  }
  return specifiers
}

const schemas = new Map()
for (const [file, kind] of manifests) {
  if (kind === 'skill') continue
  const path = new URL('../schemas/' + file.replace('.json', '.schema.json'), import.meta.url)
  schemas.set(kind, ajv.compile(JSON.parse(readFileSync(path, 'utf8'))))
}

function check(ok, message) {
  if (!ok) throw new Error(message)
}

export function identity(owner, slug, { allowReservedOwners = false, officialExtensions = {} } = {}) {
  const id = owner + '.' + slug
  check([owner, slug].every(part => typeof part === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(part))
    && id.length <= 64, 'Expected publisher/slug in lowercase kebab-case, at most 64 characters total')
  check(allowReservedOwners || !RESERVED_OWNERS.has(owner) || (owner === 'kona' && Object.hasOwn(officialExtensions, id)), `Publisher "${owner}" is reserved`)
  return id
}

function directories(root) {
  check(lstatSync(root).isDirectory(), 'Expected a directory, no symlinks: ' + root)
  return readdirSync(root).sort().filter(name => {
    if (name === '.gitkeep' && lstatSync(join(root, name)).isFile()) return false
    check(lstatSync(join(root, name)).isDirectory(), 'Expected directory: ' + join(root, name))
    return true
  })
}

function readFiles(dir) {
  const files = new Map()
  let total = 0
  function visit(folder, prefix, depth) {
    const entries = readdirSync(folder).sort()
    check(entries.length && depth <= 3, 'Unexpected folder ' + folder)
    for (const name of entries) {
      const path = join(folder, name)
      const info = lstatSync(path)
      check(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(name), 'Unexpected filename ' + path)
      if (info.isDirectory()) {
        visit(path, prefix + name + '/', depth + 1)
        continue
      }
      check(info.isFile() && info.nlink === 1, 'Links and special files are forbidden: ' + path)
      total += info.size
      check(total <= 1024 * 1024 && files.size < 40, 'Package exceeds 1 MiB or 40 files')
      const bytes = readFileSync(path)
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      check(text.trim() && !text.includes('\0'), 'Expected nonempty text: ' + path)
      files.set(prefix + name, { text, sha256: createHash('sha256').update(bytes).digest('hex') })
    }
  }
  visit(dir, '', 0)
  return files
}

function validatePluginModules(files, allowed) {
  const queue = ['index.mjs']
  const visited = new Set()
  while (queue.length) {
    const current = queue.shift()
    if (visited.has(current)) continue
    visited.add(current)
    allowed.add(current)
    const source = files.get(current).text
    const specifiers = extractModuleSpecifiers(source, current)
    for (const spec of specifiers) {
      if (spec.startsWith('node:')) continue
      check(spec.startsWith('./') || spec.startsWith('../'),
        `Bare or remote import "${spec}" in ${current} is forbidden; bundle-free community plugins may only import node: built-ins or local ./lib/*.mjs modules`)
      const target = posix.normalize(posix.join(posix.dirname(current), spec))
      check(/^lib\/[a-z0-9]+(?:-[a-z0-9]+)*\.mjs$/.test(target) && files.has(target),
        `Relative import "${spec}" in ${current} must resolve to an existing lib/<slug>.mjs file`)
      queue.push(target)
    }
  }
}

function skill(text, slug) {
  const match = /^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/.exec(text)
  check(match?.[2].trim(), 'SKILL.md requires frontmatter and instructions')
  const data = parse(match[1], { maxAliasCount: 0 })
  check(data?.name === slug, 'Skill name must match its folder')
  check(typeof data.description === 'string' && data.description.trim() && data.description.length <= 1024, 'Invalid Skill description')
  return { name: slug, summary: summarizeSkillDescription(data.description), version: data.metadata?.version }
}

function validatePublicHostname(host, { allowPlaceholderDomains = false } = {}, kindLabel = 'MCP') {
  const labels = host.split('.')
  check(!isIP(host) && labels.length >= 2
    && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    && /^[a-z]{2,63}$/.test(labels.at(-1)),
    `Use a valid public DNS name for ${kindLabel}`)
  check(!SPECIAL_DOMAINS.some(suffix => host === suffix || host.endsWith('.' + suffix)),
    `Local, intranet, and special-use domains are forbidden for ${kindLabel}`)
  check(allowPlaceholderDomains || !PLACEHOLDER_DOMAINS.some(domain => host === domain || host.endsWith('.' + domain)),
    `Replace RFC 2606 example domains before submitting a ${kindLabel} contribution`)
}

function plugin(data, id, files, allowed, options = {}) {
  check(data.id === id, 'Plugin id must match publisher.slug')
  const reviewedOfficial = Object.hasOwn(options.officialExtensions ?? {}, id) && options.officialExtensions[id] === 'plugin'
  const reviewedUi = id === 'kona.skillbuddy' && reviewedOfficial
  check(!id.startsWith('kona.') || reviewedOfficial, 'The kona namespace requires an explicitly reviewed official plugin')
  check(!data.ui || reviewedUi, 'Desktop UI is restricted to reviewed official SkillBuddy')
  if (data.ui) {
    check(data.ui.apiVersion === 1 && data.permissions.includes('ui:workspace'), 'Official UI requires API v1 and ui:workspace')
    for (const path of [data.ui.entry, ...data.ui.styles]) {
      check(files.has(path), 'Missing declared UI file: ' + path)
      allowed.add(path)
    }
  }
  check(!data.permissions.includes('ui:workspace') || Boolean(data.ui && reviewedUi), 'ui:workspace requires reviewed official UI')
  check(semver.validRange(data.engines.kona.trim()) && data.engines.kona.trim(), 'Invalid engines.kona')
  check(data.runtime.entry === 'index.mjs' && files.has('index.mjs'), 'Plugin requires index.mjs at its root')
  validatePluginModules(files, allowed)
  const contributes = data.contributes ?? {}
  const permissions = new Set(data.permissions)
  const networkHosts = data.networkHosts ?? []
  if (permissions.has('network')) {
    check(Array.isArray(data.networkHosts) && networkHosts.length > 0, 'The "network" permission requires a non-empty networkHosts allowlist')
    const seenHosts = new Set()
    for (const host of networkHosts) {
      check(!seenHosts.has(host), `Duplicate network host: ${host}`)
      seenHosts.add(host)
      validatePublicHostname(host, { allowPlaceholderDomains: Boolean(options?.allowPlaceholderDomains) }, 'plugin networkHosts')
    }
  } else {
    check(!networkHosts.length, 'networkHosts requires the "network" permission')
  }
  check(!contributes.agentTools || permissions.has('mcp:contribute'), 'Tools require mcp:contribute')
  if (contributes.agentTools) {
    const { alias } = contributes.agentTools
    check((alias !== 'github' || (id === 'kona.github' && reviewedOfficial)) && alias !== 'kona' && !alias.startsWith('kona_'), `Tool alias "${alias}" is reserved for Kona built-in MCP tools`)
  }
  check(!contributes.actuator?.events.length || permissions.has('events:subscribe'), 'Events require events:subscribe')
  const settings = data.settings ?? []
  check(new Set(settings.map(s => s.key)).size === settings.length, 'Duplicate setting')
  const secrets = new Set(data.auth?.secretKeys ?? [])
  for (const field of settings) {
    if (field.type === 'secret') {
      check(field.defaultValue === undefined && secrets.delete(field.key), 'Secret must be declared once, without a default')
    }
  }
  check(!secrets.size, 'Missing secret setting')
  for (const folder of contributes.skills ?? []) {
    const path = folder + '/SKILL.md'
    check(/^skills\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(folder) && files.has(path) && !allowed.has(path), 'Invalid bundled skill: ' + folder)
    const info = skill(files.get(path).text, folder.slice(7))
    check(info.summary.trim(), 'Empty bundled skill description')
    allowed.add(path)
  }
  const i18n = data.i18n && Object.keys(data.i18n).length ? data.i18n : undefined
  return {
    engines: data.engines,
    permissions: data.permissions,
    ...(networkHosts.length && { networkHosts }),
    ...(contributes.agentTools && { alias: contributes.agentTools.alias }),
    ...(i18n && { i18n }),
  }
}

function validateMcpUrl(rawUrl, { allowPlaceholderDomains = false } = {}) {
  const url = new URL(rawUrl)
  check(url.protocol === 'https:' && url.href === rawUrl && !url.username && !url.password && !url.port && !url.search && !url.hash,
    'Use a canonical HTTPS URL on the default port without credentials, query, or fragment')
  validatePublicHostname(url.hostname, { allowPlaceholderDomains }, 'MCP')
}

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(part => {
    const v = parseInt(part, 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(lumA, lumB) {
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05)
}

function theme(data) {
  for (const mode of ['light', 'dark']) {
    const palette = data[mode]
    const bg = luminance(palette.background)
    const fg = luminance(palette.foreground)
    const ac = luminance(palette.accent)
    check((mode === 'light' ? (bg + 0.05) / (fg + 0.05) : (fg + 0.05) / (bg + 0.05)) >= 4.5,
      mode + ' needs foreground contrast of at least 4.5:1 with matching polarity')
    check(contrastRatio(bg, ac) >= 3,
      mode + ' needs accent contrast of at least 3:1 against background')
  }
}

function surface(messages, inputs = []) {
  const { surfaceId, components } = messages[1].updateComponents
  check(surfaceId === messages[0].createSurface.surfaceId, 'Mismatched surfaceId')
  const nodes = new Map(components.map(node => [node.id, node]))
  check(nodes.size === components.length, 'Duplicate component id')
  function visit(id) {
    const node = nodes.get(id)
    check(node, 'Missing or repeated component: ' + id)
    nodes.delete(id)
    const key = { Card: 'child', Text: 'text', Column: 'children', Row: 'children' }[node.component]
    check(Object.keys(node).length === 3 && node[key], 'Unexpected component fields for ' + id)
    if (node.child) visit(node.child)
    node.children?.forEach(visit)
  }
  visit('root')
  check(!nodes.size, 'Unreachable components')
  check(new Set(inputs.map(input => input.nodeId)).size === inputs.length && inputs.every(input => input.label.trim() && components.some(node => node.id === input.nodeId && node.component === 'Text')), 'Inputs must reference unique Text components')
}

function entry(dir, owner, slug, options) {
  const id = identity(owner, slug, options)
  const files = readFiles(dir)
  const found = [...manifests.keys()].filter(name => files.has(name))
  check(found.length === 1, 'Expected exactly one manifest')
  const [manifest] = found
  const kind = manifests.get(manifest)
  if (owner === 'kona' && !options?.allowReservedOwners) check(options?.officialExtensions?.[id] === kind, 'Official content type must match the reviewed allowlist')
  const allowed = new Set([manifest, 'README.md', 'LICENSE'])
  const text = files.get(manifest).text
  const data = kind === 'skill' ? skill(text, slug) : JSON.parse(text)
  const validate = schemas.get(kind)
  if (validate && !validate(data)) throw new Error(manifest + ': ' + ajv.errorsText(validate.errors))
  const { name, summary, version } = data
  check(name.trim() && summary?.trim(), 'Name and summary are required')
  check(typeof version === 'string' && semver.valid(version) === version, 'Expected a SemVer version')
  let details = {}
  if (kind === 'plugin') details = plugin(data, id, files, allowed, options)
  if (kind === 'bot-template') check(data.id === id, 'Bot template id must match publisher.slug')
  if (kind === 'mcp') {
    validateMcpUrl(data.url, { allowPlaceholderDomains: Boolean(options?.allowPlaceholderDomains) })
    details = { transport: data.transport, url: data.url }
  }
  if (kind === 'theme') theme(data)
  if (kind === 'a2ui') surface(data.messages, data.inputs)
  const hashes = {}
  for (const [path, file] of files) {
    check(allowed.has(path), 'Unexpected file: ' + path)
    hashes[path] = file.sha256
  }
  return { id, kind, version, name, summary, manifest, ...details, files: hashes }
}

export function catalog(root, options = {}) {
  const entries = []
  const aliases = new Set()
  for (const owner of directories(root)) {
    for (const slug of directories(join(root, owner))) {
      try {
        const item = entry(join(root, owner, slug), owner, slug, options)
        if (item.alias) {
          check(!aliases.has(item.alias), 'Duplicate tool alias: ' + item.alias)
          aliases.add(item.alias)
        }
        entries.push(item)
      } catch (error) {
        throw new Error(owner + '/' + slug + ': ' + error.message, { cause: error })
      }
    }
  }
  return { schemaVersion: 1, entries }
}
