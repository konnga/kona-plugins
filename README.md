# Kona Extensions

为 Kona 贡献插件、Skill、MCP 服务配置、主题和 A2UI 卡片。每个扩展独立维护版本，仓库从源文件生成统一目录。当前为 **v1 规范草案**，尚未发布市场或接入客户端自动安装。

## 选择贡献类型

| 想做什么 | 类型 | 可直接参考的示例 | 使用边界 |
| --- | --- | --- | --- |
| 让多个 Agent 复用同一套工具，或接收平台事件 | [插件](examples/demo/word-count/) | 字数统计 | 会运行 Node.js 代码，需要人工审查 |
| 教 Agent 执行一套工作流程 | [Skill](examples/demo/review-diff/SKILL.md) | 审查代码改动 | 可从目录导入，由用户选择目标 Agent |
| 让用户配置一个已有的 MCP 服务 | [MCP](examples/demo/docs/mcp.json) | 文档检索 | 仅声明 HTTPS 地址，示例域名不可用 |
| 调整工作台配色 | [主题](examples/demo/harbor/theme.json) | 港湾 | 两套配色，待接入主题导入 |
| 展示结构化结果 | [A2UI](examples/demo/build-report/a2ui.json) | 构建摘要 | 静态只读卡片，待接入渲染器 |

## 第一次贡献

以 Node.js 22 或更高版本在仓库根目录运行。把 alice 和 review-api 换成你的 GitHub 用户名或组织名与扩展名。

~~~sh
npm ci --ignore-scripts
npm run new -- skill alice/review-api
# 编辑 extensions/alice/review-api/SKILL.md
npm run check
~~~

命令接受 plugin、skill、mcp、theme、a2ui。模板只提供起点，提交前请替换示例内容。一个 PR 可以包含同一场景的多个独立扩展。只随插件生效的 Skill 可以放在插件目录中。

- [贡献与审核流程](CONTRIBUTING.md)
- [文件格式、版本和索引约定](SPEC.md)
- [示例目录](examples/demo/)
- [许可证](LICENSE)

运行 npm run build 在 dist 下生成 registry.json 和 examples.json。前者只收录 extensions 目录下的贡献，后者供开发预览。校验与生成索引无需安装插件依赖、加载插件入口或连接 MCP 服务。
