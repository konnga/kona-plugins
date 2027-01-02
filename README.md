# Kona Extensions

为 Kona 贡献插件、Skill、MCP 服务配置、主题、A2UI 卡片和 Bot 模板。每个扩展独立维护版本，仓库从源文件生成统一目录。Kona Cloud 的发布流程读取经审核的贡献，桌面按类型安装、配置或创建本地实例；合并与校验通过后仍需市场发布。

## 选择贡献类型

| 想做什么 | 类型 | 可直接参考的示例 | 使用边界 |
| --- | --- | --- | --- |
| 让多个 Agent 复用同一套工具，或接收平台事件 | [插件](examples/demo/word-count/) | 字数统计 | 会运行 Node.js 代码，需要人工审查 |
| 教 Agent 执行一套工作流程 | [Skill](examples/demo/review-diff/SKILL.md) | 审查代码改动 | 可从目录导入，由用户选择目标 Agent |
| 让用户配置一个已有的 MCP 服务 | [MCP](examples/demo/docs/mcp.json) | 文档检索 | 仅声明 HTTPS 地址，示例域名不可用 |
| 调整工作台配色 | [主题](examples/demo/harbor/theme.json) | 港湾 | 全窗口试用、应用与恢复原配色 |
| 展示结构化结果 | [A2UI](examples/demo/build-report/a2ui.json) | 构建摘要 | 手动填写、保存项目文件，以宿主组件渲染 |
| 创建有固定职责的 Bot | [Bot 模板](examples/demo/code-review/bot-template.json) | 代码审查助手 | 用户在本机选择项目、Agent 和模型，创建后独立维护 |

## 官方内容

正式内容源还包含独立官方插件 [GitHub](extensions/kona/github/)、[飞书](extensions/kona/feishu/)、[Figma](extensions/kona/figma/)、[Sentry](extensions/kona/sentry/)、[Webhook](extensions/kona/relay/) 与 [Vercel](extensions/kona/vercel/)。其他正式内容：[SkillBuddy 官方插件](extensions/kona/skillbuddy/)、[纸墨主题](extensions/kona/paper-ink/)、[开发助手 Bot 模板](extensions/kona/developer/)、[Microsoft Learn 配置](extensions/kona/microsoft-learn/)和[项目交接卡](extensions/kona/project-handover/)。官方内容由维护者在 official-extensions.json 按 ID 和类型逐项登记；Cloud 发布端另有独立审核白名单。普通脚手架仍拒绝保留命名空间。正式内容与 examples 示例分开，进入目录不代表已经在线发布。

官方内容开发不包含 Skills；仍支持社区 Skill 贡献、市场发现与导入。Microsoft Learn 服务由 Microsoft 运营，Kona 维护配置；项目交接卡使用手动输入并保存为本地文件。

## 第一次贡献

以 Node.js 22 或更高版本在仓库根目录运行。把 alice 和 review-api 换成你的 GitHub 用户名或组织名与扩展名。

~~~sh
npm ci --ignore-scripts
npm run new -- skill alice/review-api
# 编辑 extensions/alice/review-api/SKILL.md
npm run check
~~~

命令接受 plugin、skill、mcp、theme、a2ui、bot-template。模板只提供起点，提交前请替换示例内容。一个 PR 可以包含同一场景的多个独立扩展。只随插件生效的 Skill 可以放在插件目录中。

- [贡献与审核流程](CONTRIBUTING.md)
- [文件格式、版本和索引约定](SPEC.md)
- [示例目录](examples/demo/)
- [许可证](LICENSE)

运行 npm run build 在 dist 下生成 registry.json 和 examples.json。前者只收录 extensions 目录下的贡献，后者供开发预览。校验与生成索引无需安装插件依赖、加载插件入口或连接 MCP 服务。

## 开发 SkillBuddy

界面源码位于 packages/skillbuddy，发布目录位于 extensions/kona/skillbuddy，沿用 AGPL-3.0-only 许可证。当前构建需已安装依赖的 Kona SDK 工作树：

~~~sh
node scripts/check-skillbuddy.mjs --sdk ../kona-plugin-system
node scripts/build-skillbuddy.mjs --sdk ../kona-plugin-system
# 同步桌面的首次安装快照
node scripts/build-skillbuddy.mjs --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

运行时包不依赖工作树。UI API v1 共享宿主 Vue、Buddy UI 和界面工具；只有逐项审核的 kona.skillbuddy 可以提供桌面 UI，普通插件不开放此权限。改动源码后重新构建发布文件、维护 SemVer 并通过目录校验；合并不会自动上架 Cloud。

## 开发平台插件

六个平台插件的源码位于 packages/providers，各自的清单与可分发产物位于 extensions/kona/<名称>，均沿用 AGPL-3.0-only。共享源码只在构建时复用，每个发布包的 index.mjs 都包含所需代码，不依赖桌面构建分块、工作树或 npm install。

~~~sh
node scripts/build-providers.mjs --sdk ../kona-plugin-system
node scripts/check-providers.mjs --sdk ../kona-plugin-system
npm test
npm run build
# 更新桌面离线首次安装快照，保留其他包的发布回执
node scripts/build-providers.mjs --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

每个包分别维护清单中的版本与 engines.kona。更改源码后重建对应发布产物，审核目录中的所有文件及权限，再由 Cloud 固定提交发布。更新保留本机配置与启停状态，凭据按稳定插件 ID 保存在宿主。GitHub 附带的工作流 Skill 随插件版本交付；不单独发布为官方 Skill。平台账号和真实 API 的接入验收需相应授权，离线协议测试不代表真实账号已验证。
