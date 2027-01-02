import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { syncDefaultPackage } from '../scripts/default-snapshot.mjs'

test('syncing individual official packages preserves other receipts and includes nested skills', t => {
  const host = mkdtempSync(join(tmpdir(), 'kona-default-snapshot-'))
  t.after(() => rmSync(host, { recursive: true, force: true }))
  for (const name of ['skillbuddy', 'github', 'feishu', 'figma', 'sentry', 'relay', 'vercel']) {
    syncDefaultPackage(resolve('extensions/kona', name), host)
  }
  const destination = join(host, 'resources/default-plugins')
  const receipts = readFileSync(join(destination, 'release.json'), 'utf8')
  writeFileSync(join(destination, 'kona.github/stale.mjs'), 'stale code')
  syncDefaultPackage(resolve('extensions/kona/github'), host)
  // SkillBuddy's builder uses this same helper and must not erase providers.
  syncDefaultPackage(resolve('extensions/kona/skillbuddy'), host)
  assert.equal(existsSync(join(destination, 'kona.github/stale.mjs')), false)
  assert.equal(readFileSync(join(destination, 'release.json'), 'utf8'), receipts)
  const releases = JSON.parse(receipts)
  assert.equal(Object.keys(releases).length, 7)
  assert.ok(releases['kona.github'].files['skills/github-workflow/SKILL.md'])
  for (const [id, receipt] of Object.entries(releases)) {
    for (const [path, digest] of Object.entries(receipt.files)) {
      assert.equal(createHash('sha256').update(readFileSync(join(destination, id, path))).digest('hex'), digest)
    }
  }
})
