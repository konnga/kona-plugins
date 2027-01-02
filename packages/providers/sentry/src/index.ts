import { definePlugin } from '@kona/plugin-sdk'
import { relaySignal } from '../../document'
export default definePlugin({ activate: ctx => ({ onWebhook: payload => relaySignal(ctx, payload) }) })
