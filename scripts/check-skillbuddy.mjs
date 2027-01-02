// Type-check the independently owned UI against a concrete host SDK checkout.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const argument = process.argv.indexOf('--sdk')
const sdk = resolve(argument >= 0 ? process.argv[argument + 1] : process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const buddyRoot = join(sdk, 'apps/web/node_modules/@buddy-ui/vue')
const buddyTypes = JSON.parse(readFileSync(join(buddyRoot, 'package.json'), 'utf8')).exports['.'].types
const requireSdk = createRequire(join(sdk, 'package.json'))
const directory = mkdtempSync(join(sdk, '.skillbuddy-types-'))
try {
  const config = join(directory, 'tsconfig.json')
  writeFileSync(config, JSON.stringify({ extends: join(sdk, 'apps/web/tsconfig.json'), compilerOptions: {
    paths: { '@buddy-ui/vue': [join(buddyRoot, buddyTypes)], '@kona/plugin-ui': [join(sdk, 'apps/web/src/plugin-ui-sdk.ts')],
      '@kona/shared/*': [join(sdk, 'packages/shared/src/*')],
      '*': [join(sdk, 'apps/web/node_modules/*'), join(sdk, 'node_modules/*')] },
    types: [join(dirname(requireSdk.resolve('vite/package.json')), 'client.d.ts')],
  }, include: [join(root, 'packages/skillbuddy/src/**/*.ts'), join(root, 'packages/skillbuddy/src/**/*.vue'), join(sdk, 'apps/web/src/env.d.ts')] }))
  execFileSync(process.execPath, [requireSdk.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', config], { stdio: 'inherit' })
  execFileSync(process.execPath, [join(root, 'scripts/build-skillbuddy.mjs'), '--check', '--sdk', sdk], { stdio: 'inherit' })
} finally { rmSync(directory, { recursive: true, force: true }) }
