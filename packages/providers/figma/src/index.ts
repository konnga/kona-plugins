import { definePlugin } from '@kona/plugin-sdk'
import { createReader, relaySignal } from '../../document'
import { getNode, registerFigma, type FigmaFile } from './tools'

export default definePlugin({
  activate(ctx) {
    const read = createReader(ctx, { label: 'Figma', baseUrl: 'https://api.figma.com', authorize: (headers, token) => headers.set('X-Figma-Token', token) })
    registerFigma(ctx, read)
    return {
      async testConnection() {
        const user = await read<{ handle?: string }>('/v1/me')
        const account = user.handle ?? null
        return { ok: Boolean(account), account, message: account ? '已连接 ' + account : '未读取到账号' }
      },
      async resolveContext(request) {
        const url = new URL(request.url)
        if (url.protocol !== 'https:' || url.hostname !== 'www.figma.com') return null
        const key = /^\/(?:file|design|board)\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1]
        if (!key) return null
        const nodeId = url.searchParams.get('node-id')
        if (nodeId) {
          const node = await getNode(read, key, nodeId)
          const title = String(node.name ?? nodeId).slice(0, 160)
          const content = JSON.stringify(node).slice(0, 16000)
          return { pluginId: ctx.pluginId, resolverId: request.resolverId, url: request.url, title,
            subtitle: 'Figma', badge: 'Figma', summary: String(node.type ?? 'Node') + ' · ' + nodeId,
            markdown: title + '\n' + request.url + '\n\n' + content, metadata: { key, nodeId }, resolvedAt: Date.now() }
        }
        const data = await read<FigmaFile>('/v1/files/' + key + '?depth=2')
        const content = data.document?.children?.map(page => page.name).join('\n')?.slice(0, 16000)
        if (!content) return null
        const title = data.name ?? content.split('\n')[0]?.slice(0, 80) ?? 'Figma'
        return { pluginId: ctx.pluginId, resolverId: request.resolverId, url: request.url, title,
          subtitle: 'Figma', badge: 'Figma', summary: content.slice(0, 200), markdown: title + '\n' + request.url + '\n\n' + content,
          metadata: { key }, resolvedAt: Date.now() }
      },
      onWebhook: payload => relaySignal(ctx, payload),
    }
  },
})
