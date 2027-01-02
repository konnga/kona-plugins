# SkillBuddy

Kona 官方本机 Skills、MCP、技能包与 AI 指令管理插件。

界面通过 Kona Plugin UI API v1 加载，资源扫描、原生配置写入和恢复仍由桌面后台执行。停用或卸载插件保留本机配置。

源码位于 packages/skillbuddy，重新构建使用 node scripts/build-skillbuddy.mjs --sdk <Kona checkout>。发布目录内的 ui.mjs 和 ui.css 随插件版本更新，无需重新编译桌面。
