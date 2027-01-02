import type { PluginContext } from '@kona/plugin-sdk'

export async function relaySignal(ctx: PluginContext, payload: Record<string, unknown>) {
  if (typeof payload.title !== 'string' || !payload.title.trim() || typeof payload.fingerprint !== 'string') return { emitted: 0, updated: 0 }
  const result = await ctx.intents.emitSignal({
    title: payload.title.slice(0, 240), fingerprint: payload.fingerprint.slice(0, 240),
    body: typeof payload.body === 'string' ? payload.body.slice(0, 4000) : '',
    externalUrl: typeof payload.externalUrl === 'string' && payload.externalUrl.startsWith('https://') ? payload.externalUrl : null,
    externalRef: typeof payload.externalRef === 'string' && payload.externalRef.length <= 120 ? payload.externalRef : null,
    tags: ctx.pluginId === 'kona.feishu' && payload.isReply === true ? ['回复'] : [],
  })
  return { intentId: result.item.id, emitted: Number(result.created), updated: Number(!result.created) }
}

export interface ReaderOptions {
  label: string
  baseUrl: string
  authorize(headers: Headers, token: string): void
}

// Platform-agnostic on purpose: each provider wires its own base URL and auth header so the bundled
// output of kona.feishu never contains Figma code (and vice versa).
export function createReader(ctx: PluginContext, options: ReaderOptions) {
  return async function read<T = Record<string, unknown>>(path: string): Promise<T> {
    const token = await ctx.auth.getToken('token')
    if (!token && ctx.config.get('cloudOAuth') !== true) throw new Error('请先配置 ' + options.label + ' 授权。')
    const headers = new Headers()
    if (token) options.authorize(headers, token)
    const res = await ctx.http.fetch(options.baseUrl + path, { headers, redirect: 'error' })
    if (!res.ok) throw new Error(options.label + ' 请求失败 (' + res.status + ')')
    const result = await res.json() as T & { code?: number }
    if (result.code) throw new Error(options.label + ' 授权或文档权限不足。')
    return result
  }
}
