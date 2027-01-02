import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const argument = process.argv.indexOf('--sdk')
const sdk = resolve(argument >= 0 ? process.argv[argument + 1] : process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const requireSdk = createRequire(join(sdk, 'package.json'))
const directory = mkdtempSync(join(sdk, '.provider-types-'))
try {
  const config = join(directory, 'tsconfig.json')
  writeFileSync(config, JSON.stringify({ extends: join(sdk, 'tsconfig.base.json'), compilerOptions: {
    lib: ['ES2022'], types: ['node'], paths: {
      '@kona/plugin-sdk': [join(sdk, 'packages/plugin-sdk/src/index.ts')],
      '@kona/shared/*': [join(sdk, 'packages/shared/src/*')],
      '*': [join(sdk, 'node_modules/*')],
    },
  }, include: [join(root, 'packages/providers/**/*.ts')] }))
  execFileSync(process.execPath, [requireSdk.resolve('typescript/bin/tsc'), '--noEmit', '-p', config], { stdio: 'inherit' })
  execFileSync(process.execPath, ['--import', requireSdk.resolve('tsx'), '--test',
    'tests/providers/github.test.ts', 'tests/providers/providers.test.ts'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, KONA_SDK_ROOT: sdk },
  })
  execFileSync(process.execPath, [join(root, 'scripts/build-providers.mjs'), '--check', '--sdk', sdk], { stdio: 'inherit' })
} finally { rmSync(directory, { recursive: true, force: true }) }
