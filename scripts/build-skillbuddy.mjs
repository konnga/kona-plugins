import { createRequire } from 'node:module'
import { syncDefaultPackage } from './default-snapshot.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const sdkArgument = process.argv.indexOf('--sdk')
const sdk = resolve(sdkArgument >= 0 ? process.argv[sdkArgument + 1] : process.env.KONA_SDK_ROOT || '../kona-plugin-system')
const requireSdk = createRequire(join(sdk, 'package.json'))
const requireWeb = createRequire(join(sdk, 'apps/web/package.json'))
const { build } = await import(pathToFileURL(requireSdk.resolve('vite')))
const { default: vue } = await import(pathToFileURL(requireSdk.resolve('@vitejs/plugin-vue')))
const output = join(root, 'extensions/kona/skillbuddy')
const result = await build({
  configFile: false, root, plugins: [vue()], logLevel: 'warn',
  resolve: { alias: [{ find: '@lucide/vue', replacement: join(dirname(requireWeb.resolve('@lucide/vue/package.json')), 'dist/esm/lucide-vue.mjs') },
    { find: /^@kona\/shared\/(.+)$/, replacement: join(sdk, 'packages/shared/src/$1.ts') }] },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: { write: false, target: 'es2022', minify: true, cssCodeSplit: false,
    lib: { entry: join(root, 'packages/skillbuddy/src/AgentCapabilitiesPanel.vue'), name: 'SkillBuddyView', formats: ['iife'] },
    rollupOptions: { external: ['vue', '@buddy-ui/vue', '@kona/plugin-ui'], output: {
      globals: { vue: 'host.vue', '@buddy-ui/vue': 'host.buddy', '@kona/plugin-ui': 'host.ui' },
    } },
  },
})
const files = (Array.isArray(result) ? result[0] : result).output
const script = files.find(file => file.type === 'chunk')
const css = files.find(file => file.type === 'asset' && file.fileName.endsWith('.css'))
if (!script || !css) throw new Error('SkillBuddy build did not produce its script and stylesheet')
const builtScript = 'export default function createView(host) {\n' + script.code + '\nreturn SkillBuddyView;\n}\n'
const builtCss = css.source
if (process.argv.includes('--check')) {
  const currentScript = readFileSync(join(output, 'ui.mjs'), 'utf8')
  const currentCss = readFileSync(join(output, 'ui.css'), 'utf8')
  if (currentScript !== builtScript || currentCss !== String(builtCss)) {
    throw new Error('SkillBuddy build drift detected for kona.skillbuddy; run npm run build:skillbuddy')
  }
  console.log('Verified kona.skillbuddy output is up to date')
  process.exit(0)
}
mkdirSync(output, { recursive: true })
writeFileSync(join(output, 'ui.mjs'), builtScript)
writeFileSync(join(output, 'ui.css'), builtCss)
const manifest = JSON.parse(readFileSync(join(output, 'kona-plugin.json'), 'utf8'))
console.log('Built %s v%s (UI API %d)', manifest.id, manifest.version, manifest.ui.apiVersion)
const syncArgument = process.argv.indexOf('--sync-to')
if (syncArgument >= 0) syncDefaultPackage(output, process.argv[syncArgument + 1])
