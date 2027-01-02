---
name: github-workflow
description: 使用 Kona 官方 GitHub 插件工具查询远端 Issue、PR、Commit 与 Actions CI 检查状态。
---

当任务涉及 GitHub Issue、Pull Request、Commit 或失败的 CI 检查时，优先使用 Kona 注入的 `github_*` 工具直接读取真实远端状态：

- `github_get_issue`：读取指定仓库 Issue 详情、标签与最新评论。
- `github_get_pull_request`：读取 PR 分支信息、变更统计与改动文件清单。
- `github_list_pr_checks`：检查指定 Commit SHA 或分支的 Check Runs 结果。
- `github_get_commit`：查看单个 Commit 的完整提交说明与改动文件。
