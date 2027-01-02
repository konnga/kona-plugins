import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const sdk = resolve(process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const { createPluginTestHarness } = await import(pathToFileURL(resolve(sdk, 'packages/plugin-sdk/src/testing.ts')).href)
const { pluginManifestSchema, pluginConfigIssue } = await import(pathToFileURL(resolve(sdk, 'packages/shared/src/plugins.ts')).href)
const { cloudReadProvider } = await import(pathToFileURL(resolve(sdk, 'packages/shared/src/kona-cloud.ts')).href)
import figma from '../../extensions/kona/figma/index.mjs'
import feishu from '../../extensions/kona/feishu/index.mjs'
import vercel from '../../extensions/kona/vercel/index.mjs'

function manifest(name: string) {
  return pluginManifestSchema.parse(JSON.parse(readFileSync(new URL('../../extensions/kona/' + name + '/kona-plugin.json', import.meta.url), 'utf8')))
}

test('Figma tools normalize node IDs and constrain the OAuth read endpoints', async t => {
  const requests: URL[] = []
  const h = createPluginTestHarness(figma, {
    manifest: manifest('figma'), config: { cloudOAuth: true }, fetch: async input => {
      const url = new URL(input)
      requests.push(url)
      assert.equal(cloudReadProvider(url), 'figma')
      assert.equal(url.searchParams.get('ids'), '4:15')
      if (url.pathname === '/v1/files/Key/nodes') return Response.json({ nodes: { '4:15': { document: { name: 'Login', type: 'FRAME' } } } })
      assert.equal(url.pathname, '/v1/images/Key')
      assert.equal(url.searchParams.get('format'), 'svg')
      return Response.json({ images: { '4:15': 'https://assets.example.test/export' } })
    },
  })
  await h.activate()
  t.after(() => h.deactivate())
  const resolved = await h.resolveContext({ url: 'https://www.figma.com/design/Key/name?node-id=4-15', resolverId: 'figma-url' })
  assert.equal(resolved?.title, 'Login')
  assert.deepEqual(await h.callTool('get_node', { fileKey: 'Key', nodeId: '4:15' }), { name: 'Login', type: 'FRAME' })
  const args = { fileKey: 'Key', nodeId: '4-15', format: 'svg' }
  assert.deepEqual(await h.callTool('export_image', args), { format: 'svg', scale: 1, nodeId: '4:15', url: 'https://assets.example.test/export' })
  await assert.rejects(h.callTool('export_image', { ...args, scale: 99 }))
  await assert.rejects(h.callTool('get_node', { ...args, fileKey: '../test' }))
  assert.equal(requests.length, 3)
  assert.equal(cloudReadProvider(new URL('https://api.figma.com/v1/files/Key/comments')), null)
})

test('Feishu cards are scoped to one project and never include approval arguments or credentials', async t => {
  const posts: string[] = []
  const hook = 'https://open.feishu.cn/open-apis/bot/v2/hook/test-secret'
  const h = createPluginTestHarness(feishu, {
    manifest: manifest('feishu'), config: { notify: true, projectId: 'p1', cloudOAuth: true }, secrets: { botWebhook: hook },
    fetch: async (url, init) => {
      if (init?.method !== 'POST') return Response.json({ data: { content: 'Product' } })
      assert.equal(url, hook)
      posts.push(String(init.body))
      return Response.json({ code: 0 })
    },
  })
  await h.activate()
  t.after(() => h.deactivate())
  assert.deepEqual(await h.callTool('read_document', { documentId: 'Key' }), { content: 'Product', truncated: false })
  const event = { type: 'approval.requested' as const, projectId: 'p1', at: Date.now(), title: 'Kona', requestId: 'do-not-share', summary: 'sensitive command' }
  await h.emitHostEvent({ ...event, projectId: 'other' })
  await h.emitHostEvent(event)
  await h.emitHostEvent({ ...event, type: 'preview.ready', previewUrl: 'https://test.vercel.app' })
  assert.equal(posts.length, 2)
  assert.doesNotMatch(posts.join(''), /do-not-share|sensitive command|test-secret/)
  assert.match(posts[1]!, /test.vercel.app/)
})

test('Vercel excludes production and other branches, and deploys only on a matching explicit action', async t => {
  let branch = 'feat/demo'
  let posts = 0
  const hook = 'https://api.vercel.com/v1/integrations/deploy/prj_test/test-secret'
  const h = createPluginTestHarness(vercel, {
    manifest: manifest('vercel'), config: { projectId: 'p1', vercelProject: 'prj_test', hookBranch: branch },
    secrets: { token: 'test', deployHook: hook }, gitRemote: async () => ({ branch, repository: null, remoteUrl: null }),
    fetch: async (url, init) => {
      if (init?.method === 'POST') {
        assert.equal(url, hook)
        posts++
        return Response.json({})
      }
      return Response.json({ deployments: [
        { target: 'production', state: 'READY', gitSource: { ref: branch }, url: 'prod.vercel.app' },
        { state: 'READY', gitSource: { ref: 'other' }, url: 'other.vercel.app' },
        { state: 'READY', meta: { githubCommitRef: branch }, url: 'right.vercel.app' },
      ] })
    },
  })
  await h.activate()
  t.after(() => h.deactivate())
  const event = { type: 'worktree.ready' as const, sessionId: 's', projectId: 'p1', cwd: '/test', at: Date.now() }
  await h.emitHostEvent({ ...event, projectId: 'other' })
  assert.equal(h.statusPills.length, 0)
  await h.emitHostEvent(event)
  assert.equal(h.statusPills.find(p => p.id === 'preview')?.url, 'https://right.vercel.app')
  assert.equal(posts, 0)
  const action = { sessionId: 's', pillId: 'deploy', actionId: 'deploy' }
  assert.equal((await h.invokePillAction(action)).ok, true)
  assert.equal((await h.invokePillAction(action)).ok, false)
  branch = 'main'
  assert.equal((await h.invokePillAction(action)).ok, false)
  await h.emitHostEvent(event)
  assert.equal(h.statusPills.length, 0)
  assert.equal(posts, 1)
})

test('invalid hooks and unscoped automation are rejected before saving', () => {
  const secret = { deployHook: 'https://api.vercel.com/v1/integrations/deploy/prj_test/secret' }
  assert.ok(pluginConfigIssue('kona.vercel', { vercelProject: 'other', hookBranch: 'test' }, secret))
  assert.ok(pluginConfigIssue('kona.vercel', { vercelProject: 'prj_test', hookBranch: 'main' }, secret))
  assert.equal(pluginConfigIssue('kona.vercel', { vercelProject: 'prj_test', hookBranch: 'test' }, secret), null)
  assert.ok(pluginConfigIssue('kona.sentry', { autoTriage: true }, {}))
  assert.ok(pluginConfigIssue('kona.feishu', { notify: true, projectId: 'p1' }, { botWebhook: 'https://example.org' }))
})

test('a cloud GitHub grant cannot be combined with a custom API address unless a local token takes over', () => {
  assert.ok(pluginConfigIssue('kona.github', { cloudOAuth: true, apiBaseUrl: 'https://ghe.example.com/api/v3' }, {}))
  assert.equal(pluginConfigIssue('kona.github', { cloudOAuth: true, apiBaseUrl: 'https://api.github.com/' }, {}), null)
  assert.equal(pluginConfigIssue('kona.github', { cloudOAuth: true, apiBaseUrl: 'https://ghe.example.com/api/v3' }, { token: 'ghp_test' }), null)
  assert.equal(pluginConfigIssue('kona.github', { apiBaseUrl: 'https://ghe.example.com/api/v3' }, {}), null)
})

test('Feishu and Figma bundles ship only their own platform code', () => {
  const read = (name: string) => readFileSync(new URL('../../extensions/kona/' + name + '/index.mjs', import.meta.url), 'utf8')
  const feishu = read('feishu')
  const figma = read('figma')
  assert.match(feishu, /read_document/)
  assert.doesNotMatch(feishu, /X-Figma-Token|api\.figma\.com|export_image|get_node|figma\.com/)
  assert.match(figma, /X-Figma-Token/)
  assert.doesNotMatch(figma, /open-apis|botWebhook|read_document|approval\.requested|feishu\.cn/)
})
