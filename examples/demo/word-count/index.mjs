export default {
  activate(ctx) {
    ctx.tools.register({
      name: 'count',
      description: '统计 Unicode 码点（含空白）和非空行数。',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', maxLength: 100000 } },
        required: ['text'],
        additionalProperties: false,
      },
      execute({ text }) {
        if (typeof text !== 'string' || text.length > 100000) throw new Error('Invalid text')
        return { characters: [...text].length, lines: text.split(/\r\n?|\n/).filter(line => line.trim()).length }
      },
    })
  },
}
