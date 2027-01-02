# Kona Extensions

**简体中文** | [English](README.md)

[![Validate contributions](https://github.com/konnga/kona-plugins/actions/workflows/check.yml/badge.svg)](https://github.com/konnga/kona-plugins/actions/workflows/check.yml)

为 Kona 贡献插件、Skill、MCP 服务配置、主题、A2UI 卡片和 Bot 模板。每个扩展独立维护版本，仓库从源文件生成统一目录。

## 工作方式

1. 扩展以源文件形式放在 `extensions/<发布者>/<短名>/`，官方内容放在 `extensions/kona/`。
2. `npm run build` 在 `dist/` 下生成 `registry.json` 和 `examples.json`：前者只收录 `extensions/` 下的贡献，后者供开发预览。
3. Kona Cloud 的发布流程读取经审核的贡献，桌面按类型安装、配置或创建本地实例。校验与合并通过后仍需市场发布，进入目录不代表已经在线发布。

校验与生成索引无需安装插件依赖、加载插件入口或连接 MCP 服务。

## 选择贡献类型

| 想做什么 | 类型 | 示例 | 使用边界 |
| --- | --- | --- | --- |
| 让多个 Agent 复用同一套工具，或接收平台事件 | [插件](examples/demo/word-count/) | 字数统计 | 会运行 Node.js 代码，需要人工审查 |
| 教 Agent 执行一套工作流程 | [Skill](examples/demo/review-diff/SKILL.md) | 审查代码改动 | 可从目录导入，由用户选择目标 Agent |
| 让用户配置一个已有的 MCP 服务 | [MCP](examples/demo/docs/mcp.json) | 文档检索 | 仅声明 HTTPS 地址，示例域名不可用 |
| 调整工作台配色 | [主题](examples/demo/harbor/theme.json) | 港湾 | 全窗口试用、应用与恢复原配色 |
| 展示结构化结果 | [A2UI](examples/demo/build-report/a2ui.json) | 构建摘要 | 手动填写、保存项目文件，以宿主组件渲染 |
| 创建有固定职责的 Bot | [Bot 模板](examples/demo/code-review/bot-template.json) | 代码审查助手 | 用户在本机选择项目、Agent 和模型，创建后独立维护 |

各类型的字段、版本和索引约定见 [SPEC.md](SPEC.md)。

## 官方内容

`extensions/kona/` 下的正式内容随仓库一起维护，和 `examples/` 里的示例分开：

| 名称 | ID | 类型 | 说明 |
| --- | --- | --- | --- |
| [GitHub](extensions/kona/github/) | `kona.github` | 插件 | Issues、PR、检查状态与提交查询 |
| [飞书](extensions/kona/feishu/) | `kona.feishu` | 插件 | 文档、群消息与会话通知 |
| [Figma](extensions/kona/figma/) | `kona.figma` | 插件 | 设计链接、节点与切图 |
| [Sentry](extensions/kona/sentry/) | `kona.sentry` | 插件 | 异常告警与只读预检 |
| [Webhook](extensions/kona/relay/) | `kona.relay` | 插件 | 企业微信与通用 Webhook 入池 |
| [Vercel](extensions/kona/vercel/) | `kona.vercel` | 插件 | 分支预览与部署状态 |
| [SkillBuddy](extensions/kona/skillbuddy/) | `kona.skillbuddy` | 插件 | 管理本机 Skills、MCP、技能包与 AI 指令 |
| [纸墨](extensions/kona/paper-ink/) | `kona.paper-ink` | 主题 | 暖纸底色与沉静墨色，搭配棕金强调色和完整代码配色 |
| [开发助手](extensions/kona/developer/) | `kona.developer` | Bot 模板 | 在当前项目中完成需求实现、问题排查与代码维护，交付经过验证的改动 |
| [Microsoft Learn 文档](extensions/kona/microsoft-learn/) | `kona.microsoft-learn` | MCP | 由 Kona 整理的微软官方文档检索配置，服务由 Microsoft 运营 |
| [项目交接卡](extensions/kona/project-handover/) | `kona.project-handover` | A2UI | 记录目标、完成事项、下一步和阻塞，保存为项目中的只读卡片文件 |

- 官方内容由维护者在 [official-extensions.json](official-extensions.json) 按 ID 和类型逐项登记，Cloud 发布端另有独立审核白名单。普通脚手架仍拒绝 `kona` 等保留命名空间。
- 官方内容开发不包含 Skills；社区 Skill 的贡献、市场发现与导入仍然支持。项目交接卡使用手动输入并保存为本地文件。

## 第一次贡献

需要 Node.js 22+。在仓库根目录运行，把 `alice` 和 `review-api` 换成你的 GitHub 用户名或组织名与扩展名：

~~~sh
npm ci --ignore-scripts
npm run new -- skill alice/review-api
# 编辑 extensions/alice/review-api/SKILL.md
npm run check
~~~

命令接受 plugin、skill、mcp、theme、a2ui、bot-template。模板只提供起点，提交前请替换示例内容。一个 PR 可以包含同一场景的多个独立扩展；只随插件生效的 Skill 可以放在插件目录中。

| 命令 | 作用 |
| --- | --- |
| `npm run check` | 校验示例与 `extensions/` 下的贡献 |
| `npm run build` | 校验并生成 `dist/registry.json` 与 `dist/examples.json` |
| `npm test` | 运行 `tests/` 下的测试 |

生成文件无需提交；改动规则、模板或工具时再运行 `npm test`。完整的流程与各类型的审核要点见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 仓库结构

~~~text
examples/demo/           六类示例，也是脚手架模板的来源
extensions/<owner>/      社区贡献，路径为 GitHub 用户名或组织名/短名
extensions/kona/         官方内容
packages/providers/      GitHub、飞书、Figma、Sentry、Webhook、Vercel 六个插件的源码
packages/skillbuddy/     SkillBuddy 界面源码
schemas/                 清单 Schema 快照
scripts/                 校验、索引、构建与脚手架脚本
tests/                   测试
official-extensions.json 官方内容白名单
~~~

## 开发官方包

构建与检查需要一份已安装依赖的 Kona SDK 工作树，默认位于 `../kona-plugin-system`，也可以用 `--sdk <路径>` 或环境变量 `KONA_SDK_ROOT` 指定。构建出的运行时包不依赖该工作树。

### SkillBuddy

界面源码位于 `packages/skillbuddy`，发布目录位于 `extensions/kona/skillbuddy`，沿用 AGPL-3.0-only 许可证。

~~~sh
npm run check:skillbuddy -- --sdk ../kona-plugin-system
npm run build:skillbuddy -- --sdk ../kona-plugin-system
# 同步桌面的首次安装快照
npm run build:skillbuddy -- --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

UI API v1 共享宿主 Vue、Buddy UI 和界面工具；只有逐项审核的 `kona.skillbuddy` 可以提供桌面 UI，普通插件不开放此权限。改动源码后重新构建发布文件、维护 SemVer 并通过目录校验；合并不会自动上架 Cloud。

### 平台插件

六个平台插件的源码位于 `packages/providers`，各自的清单与可分发产物位于 `extensions/kona/<名称>`，均沿用 AGPL-3.0-only。共享源码只在构建时复用，每个发布包的 `index.mjs` 都包含所需代码，不依赖桌面构建分块、工作树或 `npm install`。

~~~sh
npm run build:providers -- --sdk ../kona-plugin-system
npm run check:providers -- --sdk ../kona-plugin-system
npm test
npm run build
# 更新桌面离线首次安装快照，保留其他包的发布回执
npm run build:providers -- --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

每个包分别维护清单中的版本与 `engines.kona`。更改源码后重建对应发布产物，审核目录中的所有文件及权限，再由 Cloud 固定提交发布。更新保留本机配置与启停状态，凭据按稳定插件 ID 保存在宿主。GitHub 附带的工作流 Skill 随插件版本交付，不单独发布为官方 Skill。平台账号和真实 API 的接入验收需相应授权，离线协议测试不代表真实账号已验证。

## 许可证

仓库采用 [MIT](LICENSE)。`packages/` 下的源码与七个官方插件目录（含其分发产物）采用 AGPL-3.0-only，许可证文本见各目录下的 `LICENSE`。转载内容应保留原始授权和署名。
