import type { PluginContext } from '@kona/plugin-sdk'
import type { PluginHostEvent } from '@kona/shared/plugins'

const labels = {
  'approval.requested': '等待审批', 'approval.resolved': '审批已处理',
  'turn.completed': '会话已完成', 'turn.failed': '会话失败', 'preview.ready': '预览已就绪',
}

export function subscribeCards(ctx: PluginContext) {
  async function notify(event: PluginHostEvent) {
    if (!event.projectId || event.projectId !== ctx.config.get('projectId') || ctx.config.get('notify') !== true || event.outcome === 'cancelled') return
    const hook = ctx.auth.getSecret('botWebhook')
    if (!hook || !/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[\w-]+$/.test(hook)) return
    const label = labels[event.type as keyof typeof labels]
    const preview = event.type === 'preview.ready'
    const link = preview ? event.previewUrl : ctx.config.get<string>('cloudPage')
    const elements: unknown[] = [{ tag: 'div', text: { tag: 'plain_text', content: (event.title || label).slice(0, 140) } }]
    if (link && /^https:\/\//.test(link)) {
      const url = new URL(link)
      if (!url.username && !url.password) elements.push({ tag: 'action', actions: [
        { tag: 'button', text: { tag: 'plain_text', content: preview ? '打开预览' : '打开 Kona Cloud' }, url: url.href, type: 'primary' },
      ] })
    }
    // Never include command arguments, approval tokens or conversation content in a group card.
    const response = await ctx.http.fetch(hook, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg_type: 'interactive', card: { header: { title: { tag: 'plain_text', content: 'Kona · ' + label } }, elements } }),
    })
    const result = await response.json() as { code?: number; StatusCode?: number }
    if (!response.ok || (result.code ?? result.StatusCode) !== 0) throw new Error('飞书卡片发送失败。')
  }
  for (const type of Object.keys(labels) as (keyof typeof labels)[]) ctx.events.on(type, async event => {
    try { await notify(event) } catch { ctx.log.warn('飞书卡片发送失败，请检查群机器人配置。') }
  })
}
