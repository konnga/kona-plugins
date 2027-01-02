// @kona/plugin-sdk/index.ts
function definePlugin(definition) {
	return definition;
}
// packages/providers/github/src/index.ts
var REPO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/;
var GITHUB_API = "https://api.github.com";
function parseGitHubUrl(raw) {
	let url;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com") return null;
	const parts = url.pathname.split("/").filter(Boolean);
	if (parts.length < 4) return null;
	const [owner, repo, section, target, sub] = parts;
	if (!owner || !repo || !REPO_PATTERN.test(`${owner}/${repo}`)) return null;
	if (section === "issues" && target && /^[1-9]\d*$/.test(target)) return {
		owner,
		repo,
		kind: "issue",
		ref: target
	};
	if (section === "pull" && target && /^[1-9]\d*$/.test(target)) return {
		owner,
		repo,
		kind: "pull",
		ref: target
	};
	if (section === "commit" && target && /^[a-f0-9]{7,40}$/i.test(target)) return {
		owner,
		repo,
		kind: "commit",
		ref: target
	};
	if (section === "actions" && target === "runs" && sub && /^[1-9]\d*$/.test(sub)) return {
		owner,
		repo,
		kind: "run",
		ref: sub
	};
	return null;
}
function normalizeBaseUrl(raw) {
	const value = (raw ?? GITHUB_API).trim().replace(/\/+$/, "");
	try {
		const parsed = new URL(value);
		if (parsed.protocol === "https:" || parsed.protocol === "http:") return value;
	} catch {}
	return GITHUB_API;
}
function itemFingerprint(kind, repo, number) {
	return `github:${kind}:${repo.toLowerCase()}#${number}`;
}
function ciFingerprint(repo, workflow, branch) {
	return `github:ci:${repo.toLowerCase()}:${workflow}:${branch}`;
}
function clip(text, max = 600) {
	const value = (text ?? "").trim();
	return value.length > max ? `${value.slice(0, max)}…` : value;
}
function validateRepo(value) {
	const cleaned = value.trim();
	if (!REPO_PATTERN.test(cleaned)) throw new Error(`Invalid GitHub repository: ${value}`);
	const [owner, repo] = cleaned.split("/");
	return {
		owner,
		repo,
		full: cleaned
	};
}
var src_default = definePlugin({ activate(ctx) {
	const pillCache = /* @__PURE__ */ new Map();
	async function resolveToken() {
		const fromAuth = await ctx.auth.getToken("token");
		if (fromAuth?.trim()) return fromAuth.trim();
		if (ctx.config.get("cloudOAuth") === true) return null;
		return (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "").trim() || null;
	}
	async function ghFetch(path) {
		const token = await resolveToken();
		const baseUrl = !token && ctx.config.get("cloudOAuth") === true ? GITHUB_API : normalizeBaseUrl(ctx.config.get("apiBaseUrl"));
		const headers = {
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "kona-github-plugin/0.1.0"
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		const url = path.startsWith("http://") || path.startsWith("https://") ? path : `${baseUrl}${path}`;
		const response = await ctx.http.fetch(url, {
			headers,
			signal: AbortSignal.timeout(15e3)
		});
		if (!response.ok) {
			const remaining = response.headers.get("x-ratelimit-remaining");
			let detail = "";
			try {
				detail = (await response.json()).message ?? "";
			} catch {}
			const rateNote = remaining === "0" ? " (API rate limit exceeded — configure a Personal Access Token in plugin settings)" : "";
			throw new Error(`GitHub API ${response.status}: ${detail || response.statusText}${rateNote}`);
		}
		return response.json();
	}
	async function resolveTargetRepo(projectCwd) {
		if (projectCwd) try {
			const info = await ctx.workspace.gitRemote(projectCwd);
			if (info.repository) return info.repository;
		} catch {}
		const fallback = ctx.config.get("defaultRepo")?.trim();
		return fallback && REPO_PATTERN.test(fallback) ? fallback : null;
	}
	async function getIssueDetail(owner, repo, number) {
		const issue = await ghFetch(`/repos/${owner}/${repo}/issues/${number}`);
		const comments = issue.comments > 0 ? await ghFetch(`/repos/${owner}/${repo}/issues/${number}/comments?per_page=8`).catch(() => []) : [];
		return {
			number: issue.number,
			title: issue.title,
			state: issue.state,
			url: issue.html_url,
			author: issue.user?.login ?? "",
			labels: (issue.labels ?? []).map((label) => label.name ?? "").filter(Boolean),
			body: issue.body ?? "",
			comments: comments.map((comment) => ({
				author: comment.user?.login ?? "",
				body: clip(comment.body, 800),
				createdAt: comment.created_at
			})),
			updatedAt: issue.updated_at
		};
	}
	async function getPullRequestDetail(owner, repo, number) {
		const pr = await ghFetch(`/repos/${owner}/${repo}/pulls/${number}`);
		const files = await ghFetch(`/repos/${owner}/${repo}/pulls/${number}/files?per_page=20`).catch(() => []);
		return {
			number: pr.number,
			title: pr.title,
			state: pr.merged ? "merged" : pr.draft ? "draft" : pr.state,
			url: pr.html_url,
			author: pr.user?.login ?? "",
			headRef: pr.head?.ref ?? "",
			headSha: pr.head?.sha ?? "",
			baseRef: pr.base?.ref ?? "",
			additions: pr.additions ?? 0,
			deletions: pr.deletions ?? 0,
			changedFiles: pr.changed_files ?? files.length,
			labels: (pr.labels ?? []).map((label) => label.name ?? "").filter(Boolean),
			body: pr.body ?? "",
			files: files.map((file) => ({
				filename: file.filename,
				status: file.status,
				additions: file.additions,
				deletions: file.deletions
			})),
			updatedAt: pr.updated_at
		};
	}
	async function getCommitDetail(owner, repo, sha) {
		const commit = await ghFetch(`/repos/${owner}/${repo}/commits/${sha}`);
		return {
			sha: commit.sha,
			shortSha: commit.sha.slice(0, 7),
			url: commit.html_url,
			message: commit.commit.message,
			author: commit.author?.login ?? commit.commit.author?.name ?? "",
			date: commit.commit.author?.date ?? "",
			additions: commit.stats?.additions ?? 0,
			deletions: commit.stats?.deletions ?? 0,
			files: (commit.files ?? []).slice(0, 25).map((file) => ({
				filename: file.filename,
				status: file.status,
				additions: file.additions,
				deletions: file.deletions
			}))
		};
	}
	async function listCheckRuns(owner, repo, ref) {
		const data = await ghFetch(`/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}/check-runs?per_page=30`);
		return {
			totalCount: data.total_count ?? 0,
			runs: (data.check_runs ?? []).map((run) => ({
				name: run.name,
				status: run.status,
				conclusion: run.conclusion,
				url: run.html_url
			}))
		};
	}
	async function getWorkflowRunDetail(owner, repo, runId) {
		const run = await ghFetch(`/repos/${owner}/${repo}/actions/runs/${runId}`);
		const failedJobs = (await ghFetch(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=20`).catch(() => ({ jobs: [] }))).jobs.filter((job) => job.conclusion === "failure").map((job) => ({
			name: job.name,
			url: job.html_url,
			failedSteps: (job.steps ?? []).filter((step) => step.conclusion === "failure").map((step) => step.name)
		}));
		return {
			id: run.id,
			name: run.name,
			title: run.display_title ?? run.name,
			status: run.status,
			conclusion: run.conclusion,
			branch: run.head_branch,
			sha: run.head_sha,
			url: run.html_url,
			failedJobs,
			createdAt: run.created_at
		};
	}
	async function syncSessionBranchPill(sessionId, cwd) {
		try {
			const info = await ctx.workspace.gitRemote(cwd);
			if (!info.repository || !info.branch) {
				await ctx.statusPills.clear(sessionId, "branch-pr");
				return;
			}
			const key = `${info.repository}:${info.branch}`;
			const cached = pillCache.get(sessionId);
			if (cached && cached.key === key && Date.now() - cached.at < 45e3) return;
			pillCache.set(sessionId, {
				at: Date.now(),
				key
			});
			const [owner, repo] = info.repository.split("/");
			const pr = (await ghFetch(`/repos/${owner}/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${info.branch}`)}&per_page=1`))[0];
			if (!pr) {
				await ctx.statusPills.clear(sessionId, "branch-pr");
				return;
			}
			let checkSuffix = "";
			let tone = pr.draft ? "warn" : "info";
			if (pr.head?.sha) {
				const checks = await listCheckRuns(owner, repo, pr.head.sha).catch(() => null);
				if (checks && checks.runs.length > 0) {
					const failed = checks.runs.filter((run) => run.conclusion === "failure" || run.conclusion === "timed_out").length;
					const pending = checks.runs.filter((run) => run.status !== "completed").length;
					if (failed > 0) {
						checkSuffix = ` · ${failed} failed`;
						tone = "danger";
					} else if (pending > 0) {
						checkSuffix = " · CI running";
						tone = "warn";
					} else {
						checkSuffix = " · Checks ✓";
						tone = "ok";
					}
				}
			}
			await ctx.statusPills.set({
				id: "branch-pr",
				sessionId,
				label: `PR #${pr.number}${checkSuffix}`,
				tone,
				url: pr.html_url,
				tooltip: pr.title
			});
		} catch {}
	}
	ctx.tools.register({
		name: "get_issue",
		description: "Read a GitHub issue with labels and recent comments.",
		inputSchema: {
			type: "object",
			required: ["repo", "number"],
			properties: {
				repo: {
					type: "string",
					description: "Repository in owner/repo format."
				},
				number: {
					type: "integer",
					description: "Issue number."
				}
			},
			additionalProperties: false
		},
		async execute(args) {
			const { owner, repo } = validateRepo(String(args.repo ?? ""));
			const num = Number(args.number);
			if (!Number.isSafeInteger(num) || num <= 0) throw new Error("Invalid issue number.");
			return getIssueDetail(owner, repo, num);
		}
	});
	ctx.tools.register({
		name: "get_pull_request",
		description: "Read a GitHub pull request including branch refs, diff stats, and changed files.",
		inputSchema: {
			type: "object",
			required: ["repo", "number"],
			properties: {
				repo: {
					type: "string",
					description: "Repository in owner/repo format."
				},
				number: {
					type: "integer",
					description: "Pull request number."
				}
			},
			additionalProperties: false
		},
		async execute(args) {
			const { owner, repo } = validateRepo(String(args.repo ?? ""));
			const num = Number(args.number);
			if (!Number.isSafeInteger(num) || num <= 0) throw new Error("Invalid pull request number.");
			return getPullRequestDetail(owner, repo, num);
		}
	});
	ctx.tools.register({
		name: "list_pr_checks",
		description: "List GitHub Check Runs for a commit SHA or branch reference.",
		inputSchema: {
			type: "object",
			required: ["repo", "ref"],
			properties: {
				repo: {
					type: "string",
					description: "Repository in owner/repo format."
				},
				ref: {
					type: "string",
					description: "Commit SHA, branch name, or tag."
				}
			},
			additionalProperties: false
		},
		async execute(args) {
			const { owner, repo } = validateRepo(String(args.repo ?? ""));
			const ref = String(args.ref ?? "").trim();
			if (!ref) throw new Error("ref is required.");
			return listCheckRuns(owner, repo, ref);
		}
	});
	ctx.tools.register({
		name: "get_commit",
		description: "Read a GitHub commit message, stats, and changed file list.",
		inputSchema: {
			type: "object",
			required: ["repo", "sha"],
			properties: {
				repo: {
					type: "string",
					description: "Repository in owner/repo format."
				},
				sha: {
					type: "string",
					description: "Commit SHA (short or full)."
				}
			},
			additionalProperties: false
		},
		async execute(args) {
			const { owner, repo } = validateRepo(String(args.repo ?? ""));
			const sha = String(args.sha ?? "").trim();
			if (!/^[a-f0-9]{7,40}$/i.test(sha)) throw new Error("Invalid commit SHA.");
			return getCommitDetail(owner, repo, sha);
		}
	});
	for (const eventType of [
		"session.created",
		"turn.completed",
		"worktree.ready"
	]) ctx.events.on(eventType, async (event) => {
		if (event.sessionId && event.cwd) await syncSessionBranchPill(event.sessionId, event.cwd);
	});
	ctx.onDispose(() => {
		pillCache.clear();
	});
	return {
		async testConnection() {
			if (await resolveToken() || ctx.config.get("cloudOAuth") === true) {
				const user = await ghFetch("/user");
				return {
					ok: true,
					account: user.login,
					message: `已连接 GitHub 账号 @${user.login}`
				};
			}
			const rate = await ghFetch("/rate_limit");
			return {
				ok: true,
				account: null,
				message: `匿名模式连接正常（剩余配额 ${rate.rate.remaining}/${rate.rate.limit}）。如需私有仓库与更高配额请配置 Token。`
			};
		},
		async resolveContext(request) {
			const parsed = parseGitHubUrl(request.url);
			if (!parsed) return null;
			const repoSlug = `${parsed.owner}/${parsed.repo}`;
			if (parsed.kind === "issue") {
				const detail = await getIssueDetail(parsed.owner, parsed.repo, Number(parsed.ref));
				const commentsMd = detail.comments.length ? `\n\n### 近期评论\n${detail.comments.map((c) => `- **@${c.author}**: ${c.body}`).join("\n")}` : "";
				return {
					pluginId: ctx.pluginId,
					resolverId: request.resolverId,
					url: detail.url,
					title: `#${detail.number} ${detail.title}`,
					subtitle: `${repoSlug} · ${detail.state}`,
					badge: "GitHub Issue",
					summary: clip(detail.body, 220) || `${detail.state} · @${detail.author}`,
					markdown: `## GitHub Issue #${detail.number}: ${detail.title}\nURL: ${detail.url}\nState: ${detail.state} | Author: @${detail.author}\n\n${detail.body || "(empty body)"}${commentsMd}`,
					metadata: {
						repo: repoSlug,
						number: detail.number,
						kind: "issue"
					},
					resolvedAt: Date.now()
				};
			}
			if (parsed.kind === "pull") {
				const detail = await getPullRequestDetail(parsed.owner, parsed.repo, Number(parsed.ref));
				const filesMd = detail.files.length ? `\n\n### 变更文件 (${detail.changedFiles})\n${detail.files.map((f) => `- \`${f.filename}\` (${f.status}, +${f.additions}/-${f.deletions})`).join("\n")}` : "";
				return {
					pluginId: ctx.pluginId,
					resolverId: request.resolverId,
					url: detail.url,
					title: `PR #${detail.number} ${detail.title}`,
					subtitle: `${detail.headRef} → ${detail.baseRef} · +${detail.additions}/-${detail.deletions}`,
					badge: "GitHub PR",
					summary: clip(detail.body, 220) || `${detail.changedFiles} files changed`,
					markdown: `## GitHub PR #${detail.number}: ${detail.title}\nURL: ${detail.url}\nState: ${detail.state} | ${detail.headRef} → ${detail.baseRef} | +${detail.additions}/-${detail.deletions}\n\n${detail.body || "(empty description)"}${filesMd}`,
					metadata: {
						repo: repoSlug,
						number: detail.number,
						kind: "pull"
					},
					resolvedAt: Date.now()
				};
			}
			if (parsed.kind === "commit") {
				const detail = await getCommitDetail(parsed.owner, parsed.repo, parsed.ref);
				const firstLine = detail.message.split(/\r?\n/)[0] ?? detail.shortSha;
				const filesMd = detail.files.length ? `\n\n### 变更文件\n${detail.files.map((f) => `- \`${f.filename}\` (${f.status}, +${f.additions}/-${f.deletions})`).join("\n")}` : "";
				return {
					pluginId: ctx.pluginId,
					resolverId: request.resolverId,
					url: detail.url,
					title: `${detail.shortSha} ${clip(firstLine, 72)}`,
					subtitle: `${repoSlug} · +${detail.additions}/-${detail.deletions}`,
					badge: "GitHub Commit",
					summary: firstLine,
					markdown: `## GitHub Commit \`${detail.shortSha}\`\nURL: ${detail.url}\nAuthor: ${detail.author} | Date: ${detail.date}\n\n${detail.message}${filesMd}`,
					metadata: {
						repo: repoSlug,
						sha: detail.sha,
						kind: "commit"
					},
					resolvedAt: Date.now()
				};
			}
			const run = await getWorkflowRunDetail(parsed.owner, parsed.repo, Number(parsed.ref));
			const failedMd = run.failedJobs.length ? `\n\n### 失败任务\n${run.failedJobs.map((j) => `- **${j.name}**: ${j.failedSteps.join(", ") || "failed"} (${j.url})`).join("\n")}` : "";
			return {
				pluginId: ctx.pluginId,
				resolverId: request.resolverId,
				url: run.url,
				title: `${run.name} #${run.id}`,
				subtitle: `${run.branch} · ${run.conclusion ?? run.status}`,
				badge: "GitHub Actions",
				summary: run.title,
				markdown: `## GitHub Actions: ${run.title}\nURL: ${run.url}\nBranch: ${run.branch} | Conclusion: ${run.conclusion ?? run.status}${failedMd}`,
				metadata: {
					repo: repoSlug,
					runId: run.id,
					kind: "run"
				},
				resolvedAt: Date.now()
			};
		},
		async triggerSensor(request) {
			const repoSlug = await resolveTargetRepo(request.projectCwd);
			if (!repoSlug) return {
				emitted: 0,
				updated: 0,
				note: "未检测到 GitHub 远端仓库，请在项目目录或插件设置中填写默认仓库 (owner/repo)。"
			};
			const { owner, repo } = validateRepo(repoSlug);
			let emitted = 0;
			let updated = 0;
			const issues = await ghFetch(`/repos/${owner}/${repo}/issues?state=open&sort=updated&per_page=15`);
			for (const item of issues) {
				const isPr = Boolean(item.pull_request);
				const labels = (item.labels ?? []).map((l) => l.name ?? "").filter(Boolean);
				if ((await ctx.intents.emitSignal({
					fingerprint: itemFingerprint(isPr ? "pr" : "issue", repoSlug, item.number),
					title: `${isPr ? "PR" : "Issue"} #${item.number} · ${item.title}`,
					body: clip(item.body, 4e3),
					externalUrl: item.html_url,
					externalRef: `${repoSlug}#${item.number}`,
					tags: [isPr ? "pr" : "issue", ...labels].slice(0, 8),
					...request.projectId ? { projectId: request.projectId } : {}
				})).created) emitted += 1;
				else updated += 1;
			}
			if (ctx.config.get("syncFailedRuns") ?? true) {
				const runsData = await ghFetch(`/repos/${owner}/${repo}/actions/runs?status=failure&per_page=5`).catch(() => ({ workflow_runs: [] }));
				for (const run of runsData.workflow_runs) if ((await ctx.intents.emitSignal({
					fingerprint: ciFingerprint(repoSlug, run.name, run.head_branch),
					title: `CI 失败 · ${run.name} (${run.head_branch})`,
					body: `${run.display_title ?? run.name}\nCommit: ${run.head_sha.slice(0, 7)}\nBranch: ${run.head_branch}`,
					externalUrl: run.html_url,
					externalRef: `run:${run.id}`,
					tags: ["ci-failed"],
					...request.projectId ? { projectId: request.projectId } : {}
				})).created) emitted += 1;
				else updated += 1;
			}
			return {
				emitted,
				updated,
				note: `已从 ${repoSlug} 同步 ${emitted + updated} 条信号。`
			};
		},
		async onWebhook(payload) {
			const repoObj = payload.repository;
			const repoSlug = typeof repoObj?.full_name === "string" ? repoObj.full_name : "";
			const action = typeof payload.action === "string" ? payload.action : "event";
			const issue = payload.issue;
			if (repoSlug && typeof issue?.number === "number" && typeof issue.title === "string" && issue.title) {
				const result = await ctx.intents.emitSignal({
					fingerprint: itemFingerprint("issue", repoSlug, issue.number),
					title: `Issue #${issue.number} · ${issue.title}`,
					body: clip(issue.body, 4e3),
					externalUrl: issue.html_url ?? null,
					externalRef: `${repoSlug}#${issue.number}`,
					tags: ["webhook", action]
				});
				return {
					emitted: result.created ? 1 : 0,
					updated: result.created ? 0 : 1
				};
			}
			const pull = payload.pull_request;
			if (repoSlug && typeof pull?.number === "number" && typeof pull.title === "string" && pull.title) {
				const result = await ctx.intents.emitSignal({
					fingerprint: itemFingerprint("pr", repoSlug, pull.number),
					title: `PR #${pull.number} · ${pull.title}`,
					body: clip(pull.body, 4e3),
					externalUrl: pull.html_url ?? null,
					externalRef: `${repoSlug}#${pull.number}`,
					tags: [
						"webhook",
						"pr",
						action
					]
				});
				return {
					emitted: result.created ? 1 : 0,
					updated: result.created ? 0 : 1
				};
			}
			if (typeof payload.repo === "string" && typeof payload.title === "string" && typeof payload.fingerprint === "string") {
				const result = await ctx.intents.emitSignal({
					fingerprint: payload.fingerprint,
					title: payload.title.slice(0, 240),
					body: typeof payload.body === "string" ? clip(payload.body, 4e3) : "",
					externalUrl: typeof payload.externalUrl === "string" ? payload.externalUrl : null,
					externalRef: typeof payload.externalRef === "string" ? payload.externalRef : null,
					tags: ["webhook", "github"]
				});
				return {
					emitted: result.created ? 1 : 0,
					updated: result.created ? 0 : 1
				};
			}
			return {
				emitted: 0,
				updated: 0,
				note: "Ignored webhook payload."
			};
		}
	};
} });
export { src_default as default, parseGitHubUrl };
