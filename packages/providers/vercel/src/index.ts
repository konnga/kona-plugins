import { definePlugin } from '@kona/plugin-sdk'
import type { PluginHostEvent } from '@kona/shared/plugins'

interface Deployment {
  url: string
  target?: string | null
  state?: string
  readyState?: string
  gitSource?: { ref?: string }
  meta?: Record<string, string>
}

export default definePlugin({
  activate(ctx) {
    interface Preview { cwd: string; projectId: string; branch: string; hook?: string }
    const sessions = new Map<string, Preview>()
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const busy = new Set<string>()
    ctx.onDispose(() => { timers.forEach(clearTimeout); timers.clear(); sessions.clear() })

    async function deployments(branch?: string) {
      const token = ctx.auth.getSecret('token')
      const projectId = ctx.config.get<string>('vercelProject')?.trim()
      if (!token || !projectId) throw new Error('请配置 Vercel 项目 ID 和 Token。')
      const params = new URLSearchParams({ projectId, limit: branch ? '30' : '1' })
      const teamId = ctx.config.get<string>('teamId')?.trim()
      if (teamId) params.set('teamId', teamId)
      if (branch) params.set('branch', branch)
      const response = await ctx.http.fetch('https://api.vercel.com/v6/deployments?' + params, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(7000),
      })
      if (!response.ok) throw new Error('Vercel 查询失败 (' + response.status + ')')
      return (await response.json() as { deployments: Deployment[] }).deployments
    }

    async function refresh(event: PluginHostEvent, retries = 8) {
      const { sessionId, projectId, cwd } = event
      if (!sessionId || !cwd || !projectId || projectId !== ctx.config.get('projectId') || !ctx.auth.getSecret('token') || !ctx.config.get('vercelProject')) return
      clearTimeout(timers.get(sessionId))
      timers.delete(sessionId)
      const project = ctx.config.get<string>('vercelProject')?.trim()
      const current: Preview = { cwd, projectId, branch: '' }
      sessions.set(sessionId, current)
      const active = () => sessions.get(sessionId) === current && projectId === ctx.config.get('projectId') &&
        project === ctx.config.get<string>('vercelProject')?.trim()
      const { branch } = await ctx.workspace.gitRemote(cwd)
      if (!active()) return
      if (!branch || /^(main|master)$/i.test(branch)) {
        sessions.delete(sessionId)
        await ctx.statusPills.clear(sessionId)
        return
      }
      current.branch = branch
      const hook = ctx.auth.getSecret('deployHook')
      const hookProject = hook?.match(/^https:\/\/api\.vercel\.com\/v1\/integrations\/deploy\/([\w-]+)\/[\w-]+$/)?.[1]
      if (hook && project && hookProject === project && branch === ctx.config.get('hookBranch')) {
        current.hook = hook
        await ctx.statusPills.set({ sessionId, id: 'deploy', label: '部署预览', actionId: 'deploy', tooltip: 'Vercel · ' + branch })
      } else await ctx.statusPills.clear(sessionId, 'deploy')
      try {
        if (!active()) return
        const list = await deployments(branch)
        if (!active()) return
        const match = list.find(d => (!d.target || d.target === 'preview') &&
          (d.gitSource?.ref ?? d.meta?.githubCommitRef ?? d.meta?.gitlabCommitRef ?? d.meta?.bitbucketCommitRef) === branch)
        const state = match?.readyState ?? match?.state
        if (match && state === 'READY' && /^[a-z0-9-]+\.vercel\.app$/i.test(match.url)) {
          await ctx.statusPills.set({ sessionId, id: 'preview', label: 'Vercel 预览', tone: 'ok', url: 'https://' + match.url, tooltip: branch })
          return
        }
        const failed = state === 'ERROR' || state === 'CANCELED'
        await ctx.statusPills.set({ sessionId, id: 'preview', actionId: 'refresh', tooltip: branch + ' · 刷新',
          tone: failed ? 'danger' : 'neutral', label: failed ? '预览失败' : match ? '预览构建中' : '查找预览' })
        if (!failed && retries > 0 && active()) timers.set(sessionId, setTimeout(() => {
          void refresh(event, retries - 1).catch(() => {})
        }, 15000))
      } catch {
        if (active()) await ctx.statusPills.set({ sessionId, id: 'preview', label: '预览查询失败', tone: 'warn', actionId: 'refresh' })
      }
    }
    for (const type of ['worktree.ready','session.created','turn.completed'] as const) ctx.events.on(type, event => refresh(event))
    return {
      async testConnection() {
        await deployments()
        return { ok: true, message: '已连接 Vercel' }
      },
      async invokePillAction({ sessionId, pillId, actionId }) {
        const saved = sessions.get(sessionId)
        if (!saved || busy.has(sessionId) || saved.projectId !== ctx.config.get('projectId')) return { ok: false }
        busy.add(sessionId)
        try {
          const event = { type: 'worktree.ready' as const, sessionId, cwd: saved.cwd, projectId: saved.projectId, at: Date.now() }
          if (actionId === 'deploy' && pillId === 'deploy') {
            const { branch } = await ctx.workspace.gitRemote(saved.cwd)
            if (sessions.get(sessionId) !== saved || !saved.hook || saved.hook !== ctx.auth.getSecret('deployHook') || branch !== saved.branch || branch !== ctx.config.get('hookBranch')) return { ok: false }
            const res = await ctx.http.fetch(saved.hook, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000) })
            if (!res.ok) throw new Error('deploy')
            if (sessions.get(sessionId) !== saved) return { ok: true }
            delete saved.hook
            await ctx.statusPills.set({ sessionId, id: 'deploy', label: '已提交预览', tone: 'info' })
            clearTimeout(timers.get(sessionId))
            timers.set(sessionId, setTimeout(() => { void refresh(event).catch(() => {}) }, 10000))
          } else if (actionId === 'refresh' && pillId === 'preview') await refresh(event)
          else return { ok: false }
          return { ok: true }
        } catch {
          await ctx.statusPills.set({ sessionId, id: pillId, label: '预览操作失败', tone: 'danger', actionId })
          return { ok: false }
        } finally { busy.delete(sessionId) }
      },
    }
  },
})
