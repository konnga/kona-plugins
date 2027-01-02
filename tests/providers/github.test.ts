import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const sdk = resolve(process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const { createPluginTestHarness } = await import(pathToFileURL(resolve(sdk, 'packages/plugin-sdk/src/testing.ts')).href)
const { pluginManifestSchema, pluginConfigIssue } = await import(pathToFileURL(resolve(sdk, 'packages/shared/src/plugins.ts')).href)
const { cloudReadProvider } = await import(pathToFileURL(resolve(sdk, 'packages/shared/src/kona-cloud.ts')).href)
import githubPlugin, { parseGitHubUrl } from '../../extensions/kona/github/index.mjs'

const manifest = pluginManifestSchema.parse(
  JSON.parse(readFileSync(new URL('../../extensions/kona/github/kona-plugin.json', import.meta.url), 'utf8')),
)

test('parseGitHubUrl recognizes issues, pulls, commits, and workflow runs', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/konnga/kona/issues/12'), {
    owner: 'konnga',
    repo: 'kona',
    kind: 'issue',
    ref: '12',
  })
  assert.deepEqual(parseGitHubUrl('https://github.com/konnga/kona/pull/34'), {
    owner: 'konnga',
    repo: 'kona',
    kind: 'pull',
    ref: '34',
  })
  assert.deepEqual(parseGitHubUrl('https://github.com/konnga/kona/commit/9af7413'), {
    owner: 'konnga',
    repo: 'kona',
    kind: 'commit',
    ref: '9af7413',
  })
  assert.deepEqual(parseGitHubUrl('https://github.com/konnga/kona/actions/runs/987654'), {
    owner: 'konnga',
    repo: 'kona',
    kind: 'run',
    ref: '987654',
  })
  assert.equal(parseGitHubUrl('https://example.com/konnga/kona/pull/1'), null)
})

test('GitHub plugin registers MCP tools and handles webhook signals cleanly', async t => {
  const harness = createPluginTestHarness(githubPlugin, {
    manifest,
    config: { apiBaseUrl: 'https://api.github.com', syncFailedRuns: true },
  })
  const instance = await harness.activate()
  t.after(() => harness.deactivate())

  assert.deepEqual([...harness.registeredTools.keys()].sort(), [
    'get_commit',
    'get_issue',
    'get_pull_request',
    'list_pr_checks',
  ])

  const result = await instance.onWebhook!({
    action: 'opened',
    repository: { full_name: 'konnga/kona' },
    issue: {
      number: 99,
      title: 'Fix narrow screen layout',
      body: 'Overlap on 640px viewport.',
      html_url: 'https://github.com/konnga/kona/issues/99',
    },
  })
  assert.deepEqual(result, { emitted: 1, updated: 0 })
  assert.equal(harness.emittedSignals.length, 1)
  assert.equal(harness.emittedSignals[0]?.fingerprint, 'github:issue:konnga/kona#99')

  assert.deepEqual(await instance.onWebhook!({
    action: 'synchronize',
    repository: { full_name: 'konnga/kona' },
    pull_request: { number: 7, title: 'Add dark mode', body: '', html_url: 'https://github.com/konnga/kona/pull/7' },
  }), { emitted: 1, updated: 0 })
  assert.equal(harness.emittedSignals[1]?.fingerprint, 'github:pr:konnga/kona#7')
  assert.deepEqual(harness.emittedSignals[1]?.tags, ['webhook', 'pr', 'synchronize'])

  // Neither a GitHub webhook nor a cloud relay: nothing is emitted.
  assert.deepEqual(await instance.onWebhook!({ action: 'opened' }), { emitted: 0, updated: 0, note: 'Ignored webhook payload.' })
  assert.equal(harness.emittedSignals.length, 2)

  await harness.deactivate()
  assert.equal(harness.registeredTools.size, 0)
})

test('manual pull, raw webhooks and cloud relays share one fingerprint per issue, pull request and failing workflow branch', async t => {
  // The remote uses non-canonical casing; Kona Cloud reports the canonical "Konnga/Kona".
  const requests: URL[] = []
  const harness = createPluginTestHarness(githubPlugin, {
    manifest, config: { apiBaseUrl: 'https://api.github.com', syncFailedRuns: true },
    gitRemote: async () => ({ repository: 'konnga/kona', branch: 'main', remoteUrl: null }),
    fetch: async input => {
      const url = new URL(String(input))
      requests.push(url)
      assert.equal(url.origin, 'https://api.github.com')
      if (url.pathname.endsWith('/issues')) return Response.json([
        { number: 1, title: 'Fix login', body: 'Session expires early', html_url: 'https://github.com/konnga/kona/issues/1', labels: [{ name: 'bug' }] },
        { number: 2, title: 'Add dark mode', body: null, html_url: 'https://github.com/konnga/kona/pull/2', pull_request: { url: 'pr' }, labels: [] },
      ])
      assert.equal(url.searchParams.get('status'), 'failure')
      return Response.json({ workflow_runs: [
        { id: 501, name: 'CI', display_title: 'Fix login', head_branch: 'main', head_sha: 'abc1234000', html_url: 'https://github.com/konnga/kona/actions/runs/501', conclusion: 'failure' },
        { id: 502, name: 'CI', display_title: 'Fix login again', head_branch: 'main', head_sha: 'abc1234000', html_url: 'https://github.com/konnga/kona/actions/runs/502', conclusion: 'failure' },
        { id: 503, name: 'Release', display_title: 'v1', head_branch: 'release', head_sha: 'abc1234000', html_url: 'https://github.com/konnga/kona/actions/runs/503', conclusion: 'failure' },
      ] })
    },
  })
  const instance = await harness.activate()
  t.after(() => harness.deactivate())

  assert.deepEqual(await harness.triggerSensor({ trigger: 'manual', projectId: 'p1', projectCwd: '/repo' }),
    { emitted: 5, updated: 0, note: '已从 konnga/kona 同步 5 条信号。' })
  assert.deepEqual(harness.emittedSignals.map(signal => signal.fingerprint), [
    'github:issue:konnga/kona#1',
    'github:pr:konnga/kona#2',
    // Repeated failures of one workflow on one branch roll into a single signal instead of piling up per run.
    'github:ci:konnga/kona:CI:main',
    'github:ci:konnga/kona:CI:main',
    'github:ci:konnga/kona:Release:release',
  ])
  assert.equal(harness.emittedSignals.every(signal => signal.projectId === 'p1'), true)

  // The same issue relayed by Kona Cloud (normalizeWebhookPayload) keeps its fingerprint verbatim, so
  // the host upserts the intent created by the manual pull above rather than adding a second one.
  assert.deepEqual(await instance.onWebhook!({
    endpointId: 'ep1', provider: 'github', eventType: 'issues.opened', action: 'opened', number: 1, intentId: null,
    repo: 'Konnga/Kona', title: '[Konnga/Kona] #1 Fix login', body: 'Session expires early',
    externalUrl: 'https://github.com/konnga/kona/issues/1', externalRef: 'Konnga/Kona#1', fingerprint: 'github:issue:konnga/kona#1',
  }), { emitted: 1, updated: 0 })
  assert.equal(harness.emittedSignals[5]?.fingerprint, harness.emittedSignals[0]?.fingerprint)
  assert.equal(requests.length, 2)
})

test('cloud OAuth reads only api.github.com even when a custom API address is configured', async t => {
  const requests: URL[] = []
  const cloud = createPluginTestHarness(githubPlugin, {
    manifest, config: { cloudOAuth: true, apiBaseUrl: 'https://ghe.example.com/api/v3' },
    fetch: async input => { const url = new URL(String(input)); requests.push(url); return Response.json({ login: 'kona' }) },
  })
  const instance = await cloud.activate()
  t.after(() => cloud.deactivate())
  assert.deepEqual(await instance.testConnection!(), { ok: true, account: 'kona', message: '已连接 GitHub 账号 @kona' })
  assert.equal(requests[0]?.href, 'https://api.github.com/user')
  // Every request stays inside the endpoint set the host proxies for a cloud grant.
  assert.equal(cloudReadProvider(requests[0]!), 'github')

  // With a local token the custom address is still honored: the grant is not in use.
  const local = createPluginTestHarness(githubPlugin, {
    manifest, config: { cloudOAuth: true, apiBaseUrl: 'https://ghe.example.com/api/v3' }, secrets: { token: 'ghp_test' },
    fetch: async input => { requests.push(new URL(String(input))); return Response.json({ login: 'enterprise' }) },
  })
  const enterprise = await local.activate()
  t.after(() => local.deactivate())
  assert.equal((await enterprise.testConnection!()).account, 'enterprise')
  assert.equal(requests[1]?.href, 'https://ghe.example.com/api/v3/user')
})
