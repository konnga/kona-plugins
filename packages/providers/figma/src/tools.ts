import type { PluginContext } from '@kona/plugin-sdk'

export interface FigmaResponse {
  nodes?: Record<string, { document: Record<string, unknown> } | null>
  images?: Record<string, string | null>
}
export interface FigmaFile {
  name?: string
  document?: { children?: { name: string }[] }
}
type Read = (path: string) => Promise<FigmaResponse>

function target(file: unknown, node: unknown) {
  if (typeof file !== 'string' || !/^[\w-]{1,128}$/.test(file)) throw new Error('无效的 Figma 文件 Key。')
  if (typeof node !== 'string' || !/^\d{1,16}[:-]\d{1,16}$/.test(node)) throw new Error('请指定一个 Figma 节点 ID。')
  return { file, id: node.replace('-', ':') }
}

export async function getNode(read: Read, fileKey: unknown, nodeId: unknown) {
  const { file, id } = target(fileKey, nodeId)
  const result = await read('/v1/files/' + file + '/nodes?' + new URLSearchParams({ ids: id, depth: '2' }))
  const node = result.nodes?.[id]?.document
  if (!node) throw new Error('未找到设计节点。')
  return node
}

export function registerFigma(ctx: PluginContext, read: Read) {
  const required = ['fileKey', 'nodeId']
  const properties = { fileKey: { type: 'string' }, nodeId: { type: 'string', description: 'Node ID, e.g. 12:34 or 12-34' } }
  ctx.tools.register({
    name: 'get_node', description: 'Read a Figma design node, its styles and children.',
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    async execute(args) {
      const node = await getNode(read, args.fileKey, args.nodeId)
      if (JSON.stringify(node).length > 64000) throw new Error('节点过大，请选择更具体的子节点。')
      return node
    },
  })
  ctx.tools.register({
    name: 'export_image', description: 'Render one Figma node and return a temporary image URL.',
    inputSchema: { type: 'object', required, additionalProperties: false, properties: {
      ...properties, format: { type: 'string', enum: ['png', 'jpg', 'svg'] }, scale: { type: 'number', minimum: 0.01, maximum: 4 },
    } },
    async execute({ fileKey, nodeId, format = 'png', scale = 1 }) {
      const { file, id } = target(fileKey, nodeId)
      if (typeof format !== 'string' || !['png','jpg','svg'].includes(format) || typeof scale !== 'number' || !Number.isFinite(scale) || scale < 0.01 || scale > 4) throw new Error('无效的切图参数。')
      const result = await read('/v1/images/' + file + '?' + new URLSearchParams({ ids: id, format, scale: String(scale) }))
      const url = result.images?.[id]
      if (!url || new URL(url).protocol !== 'https:') throw new Error('Figma 无法渲染该节点。')
      return { nodeId: id, url, format, scale }
    },
  })
}
