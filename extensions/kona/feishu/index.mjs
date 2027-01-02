// @kona/plugin-sdk/index.ts
function definePlugin(definition) {
	return definition;
}
// packages/providers/document.ts
async function relaySignal(ctx, payload) {
	if (typeof payload.title !== "string" || !payload.title.trim() || typeof payload.fingerprint !== "string") return {
		emitted: 0,
		updated: 0
	};
	const result = await ctx.intents.emitSignal({
		title: payload.title.slice(0, 240),
		fingerprint: payload.fingerprint.slice(0, 240),
		body: typeof payload.body === "string" ? payload.body.slice(0, 4e3) : "",
		externalUrl: typeof payload.externalUrl === "string" && payload.externalUrl.startsWith("https://") ? payload.externalUrl : null,
		externalRef: typeof payload.externalRef === "string" && payload.externalRef.length <= 120 ? payload.externalRef : null,
		tags: ctx.pluginId === "kona.feishu" && payload.isReply === true ? ["回复"] : []
	});
	return {
		intentId: result.item.id,
		emitted: Number(result.created),
		updated: Number(!result.created)
	};
}
function createReader(ctx, options) {
	return async function read(path) {
		const token = await ctx.auth.getToken("token");
		if (!token && ctx.config.get("cloudOAuth") !== true) throw new Error("请先配置 " + options.label + " 授权。");
		const headers = new Headers();
		if (token) options.authorize(headers, token);
		const res = await ctx.http.fetch(options.baseUrl + path, {
			headers,
			redirect: "error"
		});
		if (!res.ok) throw new Error(options.label + " 请求失败 (" + res.status + ")");
		const result = await res.json();
		if (result.code) throw new Error(options.label + " 授权或文档权限不足。");
		return result;
	};
}
// packages/providers/feishu/src/cards.ts
var labels = {
	"approval.requested": "等待审批",
	"approval.resolved": "审批已处理",
	"turn.completed": "会话已完成",
	"turn.failed": "会话失败",
	"preview.ready": "预览已就绪"
};
function subscribeCards(ctx) {
	async function notify(event) {
		if (!event.projectId || event.projectId !== ctx.config.get("projectId") || ctx.config.get("notify") !== true || event.outcome === "cancelled") return;
		const hook = ctx.auth.getSecret("botWebhook");
		if (!hook || !/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[\w-]+$/.test(hook)) return;
		const label = labels[event.type];
		const preview = event.type === "preview.ready";
		const link = preview ? event.previewUrl : ctx.config.get("cloudPage");
		const elements = [{
			tag: "div",
			text: {
				tag: "plain_text",
				content: (event.title || label).slice(0, 140)
			}
		}];
		if (link && /^https:\/\//.test(link)) {
			const url = new URL(link);
			if (!url.username && !url.password) elements.push({
				tag: "action",
				actions: [{
					tag: "button",
					text: {
						tag: "plain_text",
						content: preview ? "打开预览" : "打开 Kona Cloud"
					},
					url: url.href,
					type: "primary"
				}]
			});
		}
		const response = await ctx.http.fetch(hook, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(7e3),
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				msg_type: "interactive",
				card: {
					header: { title: {
						tag: "plain_text",
						content: "Kona · " + label
					} },
					elements
				}
			})
		});
		const result = await response.json();
		if (!response.ok || (result.code ?? result.StatusCode) !== 0) throw new Error("飞书卡片发送失败。");
	}
	for (const type of Object.keys(labels)) ctx.events.on(type, async (event) => {
		try {
			await notify(event);
		} catch {
			ctx.log.warn("飞书卡片发送失败，请检查群机器人配置。");
		}
	});
}
// packages/providers/feishu/src/index.ts
var src_default = definePlugin({ activate(ctx) {
	const read = createReader(ctx, {
		label: "飞书",
		baseUrl: "https://open.feishu.cn",
		authorize: (headers, token) => headers.set("Authorization", "Bearer " + token)
	});
	subscribeCards(ctx);
	ctx.tools.register({
		name: "read_document",
		description: "Read a Feishu docx document by its document ID.",
		inputSchema: {
			type: "object",
			properties: { documentId: { type: "string" } },
			required: ["documentId"],
			additionalProperties: false
		},
		async execute({ documentId }) {
			if (typeof documentId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)) throw new Error("无效的文档 ID。");
			const content = (await read("/open-apis/docx/v1/documents/" + documentId + "/raw_content")).data?.content ?? "";
			return {
				content: content.slice(0, 32e3),
				truncated: content.length > 32e3
			};
		}
	});
	return {
		async testConnection() {
			const account = (await read("/open-apis/authen/v1/user_info")).data?.name ?? null;
			return {
				ok: Boolean(account),
				account,
				message: account ? "已连接 " + account : "未读取到账号"
			};
		},
		async resolveContext(request) {
			const url = new URL(request.url);
			if (url.protocol !== "https:" || !url.hostname.endsWith(".feishu.cn")) return null;
			const key = /^\/docx\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1];
			if (!key) return null;
			const data = await read("/open-apis/docx/v1/documents/" + key + "/raw_content");
			const content = data.data?.content?.slice(0, 16e3);
			if (!content) return null;
			const title = data.name ?? content.split("\n")[0]?.slice(0, 80) ?? "飞书";
			return {
				pluginId: ctx.pluginId,
				resolverId: request.resolverId,
				url: request.url,
				title,
				subtitle: "飞书",
				badge: "飞书",
				summary: content.slice(0, 200),
				markdown: title + "\n" + request.url + "\n\n" + content,
				metadata: { key },
				resolvedAt: Date.now()
			};
		},
		onWebhook: (payload) => relaySignal(ctx, payload)
	};
} });
export { src_default as default };
