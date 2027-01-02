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
// packages/providers/figma/src/tools.ts
function target(file, node) {
	if (typeof file !== "string" || !/^[\w-]{1,128}$/.test(file)) throw new Error("无效的 Figma 文件 Key。");
	if (typeof node !== "string" || !/^\d{1,16}[:-]\d{1,16}$/.test(node)) throw new Error("请指定一个 Figma 节点 ID。");
	return {
		file,
		id: node.replace("-", ":")
	};
}
async function getNode(read, fileKey, nodeId) {
	const { file, id } = target(fileKey, nodeId);
	const node = (await read("/v1/files/" + file + "/nodes?" + new URLSearchParams({
		ids: id,
		depth: "2"
	}))).nodes?.[id]?.document;
	if (!node) throw new Error("未找到设计节点。");
	return node;
}
function registerFigma(ctx, read) {
	const required = ["fileKey", "nodeId"];
	const properties = {
		fileKey: { type: "string" },
		nodeId: {
			type: "string",
			description: "Node ID, e.g. 12:34 or 12-34"
		}
	};
	ctx.tools.register({
		name: "get_node",
		description: "Read a Figma design node, its styles and children.",
		inputSchema: {
			type: "object",
			properties,
			required,
			additionalProperties: false
		},
		async execute(args) {
			const node = await getNode(read, args.fileKey, args.nodeId);
			if (JSON.stringify(node).length > 64e3) throw new Error("节点过大，请选择更具体的子节点。");
			return node;
		}
	});
	ctx.tools.register({
		name: "export_image",
		description: "Render one Figma node and return a temporary image URL.",
		inputSchema: {
			type: "object",
			required,
			additionalProperties: false,
			properties: {
				...properties,
				format: {
					type: "string",
					enum: [
						"png",
						"jpg",
						"svg"
					]
				},
				scale: {
					type: "number",
					minimum: .01,
					maximum: 4
				}
			}
		},
		async execute({ fileKey, nodeId, format = "png", scale = 1 }) {
			const { file, id } = target(fileKey, nodeId);
			if (typeof format !== "string" || ![
				"png",
				"jpg",
				"svg"
			].includes(format) || typeof scale !== "number" || !Number.isFinite(scale) || scale < .01 || scale > 4) throw new Error("无效的切图参数。");
			const url = (await read("/v1/images/" + file + "?" + new URLSearchParams({
				ids: id,
				format,
				scale: String(scale)
			}))).images?.[id];
			if (!url || new URL(url).protocol !== "https:") throw new Error("Figma 无法渲染该节点。");
			return {
				nodeId: id,
				url,
				format,
				scale
			};
		}
	});
}
// packages/providers/figma/src/index.ts
var src_default = definePlugin({ activate(ctx) {
	const read = createReader(ctx, {
		label: "Figma",
		baseUrl: "https://api.figma.com",
		authorize: (headers, token) => headers.set("X-Figma-Token", token)
	});
	registerFigma(ctx, read);
	return {
		async testConnection() {
			const account = (await read("/v1/me")).handle ?? null;
			return {
				ok: Boolean(account),
				account,
				message: account ? "已连接 " + account : "未读取到账号"
			};
		},
		async resolveContext(request) {
			const url = new URL(request.url);
			if (url.protocol !== "https:" || url.hostname !== "www.figma.com") return null;
			const key = /^\/(?:file|design|board)\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1];
			if (!key) return null;
			const nodeId = url.searchParams.get("node-id");
			if (nodeId) {
				const node = await getNode(read, key, nodeId);
				const title = String(node.name ?? nodeId).slice(0, 160);
				const content = JSON.stringify(node).slice(0, 16e3);
				return {
					pluginId: ctx.pluginId,
					resolverId: request.resolverId,
					url: request.url,
					title,
					subtitle: "Figma",
					badge: "Figma",
					summary: String(node.type ?? "Node") + " · " + nodeId,
					markdown: title + "\n" + request.url + "\n\n" + content,
					metadata: {
						key,
						nodeId
					},
					resolvedAt: Date.now()
				};
			}
			const data = await read("/v1/files/" + key + "?depth=2");
			const content = data.document?.children?.map((page) => page.name).join("\n")?.slice(0, 16e3);
			if (!content) return null;
			const title = data.name ?? content.split("\n")[0]?.slice(0, 80) ?? "Figma";
			return {
				pluginId: ctx.pluginId,
				resolverId: request.resolverId,
				url: request.url,
				title,
				subtitle: "Figma",
				badge: "Figma",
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
