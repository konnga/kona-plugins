import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { syncDefaultPackage } from './default-snapshot.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const argument = process.argv.indexOf('--sdk')
const sdk = resolve(argument >= 0 ? process.argv[argument + 1] : process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const requireSdk = createRequire(join(sdk, 'package.json'))
const { build } = await import(pathToFileURL(requireSdk.resolve('vite')))
const sync = process.argv.indexOf('--sync-to')
const syncHost = sync >= 0 ? resolve(process.argv[sync + 1]) : null
const checkOnly = process.argv.includes('--check')
process.chdir(root)
for (const provider of ['github', 'feishu', 'figma', 'sentry', 'relay', 'vercel']) {
  const output = join(root, 'extensions/kona', provider)
  const result = await build({
    configFile: false, root, logLevel: 'warn',
    resolve: { alias: [{ find: '@kona/plugin-sdk', replacement: join(sdk, 'packages/plugin-sdk/src/index.ts') }] },
    build: { write: false, target: 'node22', minify: false,
      lib: { entry: join(root, 'packages/providers', provider, 'src/index.ts'), formats: ['es'] },
      rollupOptions: { output: { codeSplitting: false } },
    },
  })
  const files = (Array.isArray(result) ? result[0] : result).output
  if (files.length !== 1 || files[0].type !== 'chunk' || files[0].imports.length || files[0].dynamicImports.length) {
    throw new Error('Expected one self-contained module for ' + provider)
  }
  const built = files[0].code.replace(/^\/\/ .*packages\/plugin-sdk\/src\//gm, '// @kona/plugin-sdk/')
  const targetFile = join(output, 'index.mjs')
  if (checkOnly) {
    const existing = readFileSync(targetFile, 'utf8')
    if (existing !== built) throw new Error(`Provider build drift detected for kona.${provider}; run npm run build:providers`)
    console.log('Verified kona.%s output is up to date', provider)
    continue
  }
  writeFileSync(targetFile, built)
  const manifest = JSON.parse(readFileSync(join(output, 'kona-plugin.json'), 'utf8'))
  console.log('Built %s v%s', manifest.id, manifest.version)
  if (syncHost) syncDefaultPackage(output, syncHost)
}
