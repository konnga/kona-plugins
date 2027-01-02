import { definePlugin } from '@kona/plugin-sdk'
import { createReader, relaySignal } from '../../document'
import { subscribeCards } from './cards'

type Docx = { name?: string; data?: { content?: string } }

export default definePlugin({
  activate(ctx) {
    const read = createReader(ctx, { label: '飞书', baseUrl: 'https://open.feishu.cn', authorize: (headers, token) => headers.set('Authorization', 'Bearer ' + token) })
    subscribeCards(ctx)
    ctx.tools.register({
      name: 'read_document', description: 'Read a Feishu docx document by its document ID.',
      inputSchema: { type: 'object', properties: { documentId: { type: 'string' } }, required: ['documentId'], additionalProperties: false },
      async execute({ documentId }) {
        if (typeof documentId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)) throw new Error('无效的文档 ID。')
        const result = await read<Docx>('/open-apis/docx/v1/documents/' + documentId + '/raw_content')
        const content = result.data?.content ?? ''
        return { content: content.slice(0, 32000), truncated: content.length > 32000 }
      },
    })
    return {
      async testConnection() {
        const user = await read<{ data?: { name?: string } }>('/open-apis/authen/v1/user_info')
        const account = user.data?.name ?? null
        return { ok: Boolean(account), account, message: account ? '已连接 ' + account : '未读取到账号' }
      },
      async resolveContext(request) {
        const url = new URL(request.url)
        if (url.protocol !== 'https:' || !url.hostname.endsWith('.feishu.cn')) return null
        const key = /^\/docx\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1]
        if (!key) return null
        const data = await read<Docx>('/open-apis/docx/v1/documents/' + key + '/raw_content')
        const content = data.data?.content?.slice(0, 16000)
        if (!content) return null
        const title = data.name ?? content.split('\n')[0]?.slice(0, 80) ?? '飞书'
        return { pluginId: ctx.pluginId, resolverId: request.resolverId, url: request.url, title,
          subtitle: '飞书', badge: '飞书', summary: content.slice(0, 200), markdown: title + '\n' + request.url + '\n\n' + content,
          metadata: { key }, resolvedAt: Date.now() }
      },
      onWebhook: payload => relaySignal(ctx, payload),
    }
  },
})
