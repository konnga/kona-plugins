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
// packages/providers/sentry/src/index.ts
var src_default = definePlugin({ activate: (ctx) => ({ onWebhook: (payload) => relaySignal(ctx, payload) }) });
export { src_default as default };
