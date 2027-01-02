# Kona 扩展贡献规范 v1 草案

一个可单独安装、升级和停用的内容占用一个目录。作者保留原生格式，构建工具统一产出检索字段。Kona 客户端如何安装、执行或展示，由类型决定。本文的客户端行为属于接入约定，尚未发布。

## 目录和身份

~~~text
extensions/
  alice/
    review-api/SKILL.md
    observatory/kona-plugin.json
    observatory/index.mjs
    observatory/skills/report/SKILL.md
    reference/mcp.json
    harbor/theme.json
    build-report/a2ui.json
~~~

- 路径为 extensions/发布者/短名。ID 由两段以点拼接，如 alice.review-api。每段只允许小写 ASCII 字母、数字与单个分隔连字符，ID 总长不超过 64。不同类型共用命名空间；kona、konnga、demo、official、system、builtin 等官方与系统发布者名称在正式目录中保留。展示名称可翻译，ID 保持不变。官方独立分发内容通过维护者审核的 official-extensions.json 精确登记 ID 与类型；不会整体放开 kona 命名空间，宿主内置插件仍走独立目录。
- 每个目录根部恰好一个主文件，可另放 README.md 和 LICENSE。文件为 UTF-8，单包最多 40 个文件、1 MiB。不接受链接、二进制、隐藏文件、依赖目录或安装脚本。插件入口、经入口相对引用的 lib/*.mjs 模块和声明的内嵌 Skill 是额外允许的文件。
- 每项有独立 SemVer 版本，首次可用 0.1.0。JSON 类贡献使用 name、summary 和 version。名称最多 80 字符，摘要最多 240 字符。不要把作者字段或市场标签塞进受宿主严格校验的清单。
- 包含插件和 Skill 的场景可选两种方式。依赖某插件工具、仅随其升级的 Skill 放入插件包。可以独立使用的工作流单独提交，描述中说明需要的工具。安装一个条目不会递归安装其他条目。

## 六类主文件

### 插件 · kona-plugin.json

[示例](examples/demo/word-count/) · [宿主 Schema 快照](schemas/kona-plugin.schema.json)

采用 Kona 的 pluginManifestSchema。id 与路径一致，kona 命名空间按精确 ID 和类型登记官方内容；github 工具前缀由 kona.github 保留，kona、kona_* 仍由宿主保留。engines.kona 声明兼容范围。v1 社区贡献要求 runtime.entry 指向根目录可阅读的 index.mjs（可拆分为被入口静态引用的 lib/<短名>.mjs 辅助模块），默认导出带 activate(ctx) 的对象。可在自己的项目中使用 SDK 的类型定义编写，但提交的 .mjs 仅允许导入 node: 内置模块或包内 ./lib/*.mjs 相对模块，不得保留 @kona/plugin-sdk 或第三方裸包导入。禁止依赖用户执行 npm install、下载并执行第二段代码或提交压缩混淆产物。七个独立官方插件同样提交自包含的根 index.mjs。

- contributes.agentTools 需要 mcp:contribute 和不重复的 alias。工具名由宿主拼成 alias_tool。插件的 MCP 工具不再提交一份 mcp.json。
- 订阅宿主事件需要 events:subscribe。按实际需要声明网络、工作区、意图、会话或审批权限，并在 PR 说明触发条件。申请 `network` 权限时必须同时通过 `networkHosts` 声明规范化小写公开域名白名单（禁止 IP、内网／特殊用途域名与重复项；未申请 `network` 时不得填写 `networkHosts`）。密钥使用 type 为 secret 的设置项与 auth.secretKeys 配对，无默认值。
- 可选 `i18n` 字段按 BCP-47 区域键（如 `"zh-CN"`、`"en"`）提供本地化的 `name` 与 `summary`，供扩展市场按当前界面语言覆盖展示。
- contributes.skills 可引用 skills/短名，每个子目录只含 SKILL.md。内嵌 Skill 随插件版本更新。当前宿主可识别目录，具体 Agent 是否加载须单独验证。
- Node.js 子进程仍有系统访问能力。声明的权限只描述意图和部分宿主接口检查（含 `ctx.http.fetch` 的 `networkHosts` 校验），无法限制任意 Node.js 代码。收录前须审查源码，安装与启用分开确认。

### Skill · SKILL.md

[示例](examples/demo/review-diff/SKILL.md) · [Agent Skills 格式](https://agentskills.io/specification)

YAML 前言的 name 与短名一致，description 说明何时使用，最长 1024 字符（超过 240 字符时，目录索引 summary 自动取前 239 字符并加 `…`，SKILL.md 保留完整描述）。独立 Skill 通过 metadata.version 字符串声明版本，正文必须包含指令。v1 仅收录文本工作流。安装前由用户选择目标 Agent 和项目或用户范围，同名冲突交给用户处理，不能覆盖其他来源。

### MCP · mcp.json

[示例](examples/demo/docs/mcp.json) · [Schema](schemas/mcp.schema.json)

v1 先收录 transport 为 streamable-http 的 HTTPS 服务配置。url 使用默认 443 端口的规范化公开域名服务端点，暂不支持自定义端口与 IP 字面量，禁止用户名、密码、查询串、片段、内嵌密钥、私有／特殊用途域名（如 .local、.internal、.home.arpa、.lan、nip.io）以及未替换的 example.com／example.org／example.net 占位域名。自动检查覆盖 URL 结构，域名归属和数据处理由人工核验。服务需要认证时在客户端单独配置。暂不收录本地命令、命令参数、请求头或可执行安装程序。

客户端将配置转成 MCP 候选，目标支持该传输方式才允许写入。用户确认目标和数据发送范围后，复用 Kona 现有变更预览与恢复流程。浏览目录时不探测 URL。桌面对经过独立审核的具体 ID 和端点提供用户主动触发的连接检查，执行 initialize、初始化确认及 tools/list，不调用工具或发送项目内容；结果带检查时间，仅表示服务可达，不表示 Agent 已加载配置。

### 主题 · theme.json

[示例](examples/demo/harbor/theme.json) · [Schema](schemas/theme.schema.json)

light 和 dark 均提供 background、foreground、accent 三个六位十六进制颜色和 0 到 100 的整数 contrast，并可按需提供 syntax（keyword、string、number、function 四项代码高亮六位十六进制色）。contrast 是 Kona 界面参数，前景与背景的计算对比度另需达到 4.5:1，强调色与背景对比度需达到 3:1。客户端合并到对应模式的 AppearancePalette，沿用用户字体、字号与密度，由宿主生成 Buddy UI 变量。禁止注入 CSS、脚本或远程资源。应用前应支持预览和取消。

### A2UI · a2ui.json

[示例](examples/demo/build-report/a2ui.json) · [Schema](schemas/a2ui.schema.json) · [协议](https://a2ui.org/specification/v1.0-a2ui/)

外层 version 表示作品版本。messages 为 A2UI 1.0 的只读子集，按顺序提供 createSurface、updateComponents，两者 surfaceId 一致。catalogId 固定为示例中的 Basic Catalog 标识，客户端须本地解析，禁止按此地址动态加载组件。

| 组件 | 内容 |
| --- | --- |
| Card | child 指向一个组件 |
| Column、Row | children 按顺序列出子组件 ID |
| Text | text 是纯文本，最多 1000 字符 |

最多 64 个节点。以 root 为唯一根，每个节点仅出现一次，禁止循环、缺失引用和孤立节点。v1 仅描述静态布局，无事件、函数、数据绑定、HTML 或第三方组件执行。

模板可选 inputs 数组（1–16 项），每项仅含 nodeId 和非空 label（最多 80 字），且指向不同的现有 Text 节点。用户手动输入对应纯文本（非空、无空字符、每项最多 1000 字），客户端只替换声明节点的 text，并移除 inputs；缺项、多项、重复目标、非 Text 目标和表达式字段均拒绝。动态数据绑定、Agent 输出和动作权限仍需独立协议。

桌面「创建项目卡片」在所选项目根目录排他创建 .a2ui.json 文件，不覆盖文件或符号链接，不创建任务或会话。文件封装为 schemaVersion: 1、template: { reference, sha256 } 和 document；reference 保存模板的市场 ID、类型、版本、分发来源与固定提交，sha256 为模板原文件摘要，document 为填入后的可编辑文档。来源只说明模板版本，不认证本地内容完整性。文件工作区默认渲染卡片，源码模式复用普通文件编辑和冲突保护；也支持直接保存未封装的有效 A2UI 文档。

### Bot 模板 · bot-template.json

[示例](examples/demo/code-review/bot-template.json) · [Schema](schemas/bot-template.schema.json)

`schemaVersion` 为 1；`id` 与 publisher.slug 路径一致，`version` 使用 SemVer。名称最多 64 字，摘要最多 240 字，职责指令 `instructions` 最多 4000 字，均不可为空白或含空字符。头像使用 Kona 现有风格与种子（0 至 999999），仅 round 可附带形状、表情和颜色。

不接受项目、执行者、模型、密钥、记忆或运行记录等本地字段。用户预览后自行选择本机项目、Agent 与模型，确认保存才创建 Bot，不启动任务。一个模板可创建多个独立实例。桌面保存模板 ID、版本、固定仓库提交和文件摘要作为来源；桌面在固定提交和摘要校验后比较原模板、本地 Bot 与市场版本。名称、职责和头像可逐项选择，本地改过的字段默认不选；保存时重新校验发布版本和 Bot revision，只更新选中字段并将来源推进到用户确认的版本。项目、执行者、路由和记忆不随模板更新；全部保留也可确认新版来源。原模板不可用或校验失败时阻止更新，允许重试。

Schema 由 Kona 的 `packages/shared/src/bot-template.ts` 导出。在可信 Kona 工作树根目录运行 `node --import tsx ../kona-plugins/scripts/export-bot-template-schema.mjs` 同步快照，避免单独修改导出文件。

## 目录生成和消费

运行 npm run build。校验器按发布者和短名排序，输出确定性的 JSON。dist/registry.json 对应 extensions，dist/examples.json 对应 examples，示例永远不进入正式索引。

| 字段 | 约定 |
| --- | --- |
| schemaVersion | 索引结构版本，当前为数字 1，与扩展和 A2UI 协议版本独立 |
| entries | 每项含 id、kind、name、summary、version、manifest、files |
| kind | plugin、skill、mcp、theme、a2ui、bot-template 之一 |
| manifest | 目录下的主文件名 |
| files | 包内相对路径到原始文件字节 SHA-256 小写十六进制摘要的映射 |
| 插件附加项 | engines、permissions，以及存在时的 networkHosts、alias、i18n |
| MCP 附加项 | transport、url |

当前产物供本地验证，没有公开下载源。正式发布前建议在合并后由可信任务绑定仓库提交和索引，单独审查发布权限。客户端固定同一提交读取索引与文件，验证路径、文件列表与摘要，拒绝未知索引版本，跳过不支持的类型。文件摘要只能检测内容变化，来源可信度还取决于发布通道。升级时重新展示权限和服务地址变化，保留上一版本供恢复。不得将 PR 的预览产物直接用于自动安装。

## 官方 SkillBuddy UI 包

kona.skillbuddy 在 official-extensions.json 中按 plugin 审核登记。清单需 ui:workspace 权限及 ui.apiVersion: 1，入口固定 ui.mjs，样式固定 ui.css；目录对两者记录原始文件摘要，校验不执行脚本。桌面只接受可信发布通道并验证 engines.kona、API 版本及摘要；这不是社区插件的任意 UI 加载接口。包内 AGPL 许可证适用于迁入的 SkillBuddy 源码与产物。

GitHub、飞书、Figma、Sentry、Webhook（kona.relay）和 Vercel 也在精确官方名单中按 plugin 登记，各自独立维护版本、源码与发布文件。它们不能声明桌面 UI。Kona 默认快照记录七个包的全部文件摘要，首次安装默认启用；已存在的配置、凭据与启停状态沿用。后续升级来自 Cloud 审核目录，卸载标记阻止重启后装回。
