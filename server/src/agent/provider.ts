// 用途：pi-ai 模型提供方注册（DeepSeek / 任意 OpenAI-compatible baseUrl 由环境变量配置）。
import { createModels, createProvider, type Model } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { config } from '../config/env.js'

export const PROVIDER_ID = 'minihub'

const upstreamModel = {
  id: config.upstreamModel,
  name: config.upstreamModel,
  api: 'openai-completions' as const,
  provider: PROVIDER_ID,
  baseUrl: config.upstreamBase,
  reasoning: false,
  input: ['text'] as ('text' | 'image')[],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: config.upstreamContextWindow,
  maxTokens: config.upstreamMaxTokens
}

const provider = createProvider({
  id: PROVIDER_ID,
  name: 'Minihub Upstream',
  baseUrl: config.upstreamBase,
  auth: {
    apiKey: {
      name: 'Minihub upstream API key',
      resolve: async () => {
        if (!config.upstreamKey) return undefined
        return { auth: { apiKey: config.upstreamKey }, source: 'env:UPSTREAM_API_KEY' }
      }
    }
  },
  models: [upstreamModel as unknown as Model<'openai-completions'>],
  api: openAICompletionsApi()
})

const models = createModels()
models.setProvider(provider)

export function getModel(): Model<any> {
  const model = models.getModel(PROVIDER_ID, config.upstreamModel)
  if (!model) throw new Error(`找不到已配置的模型 ${config.upstreamModel}`)
  return model
}

/** 供 pi-agent-core 使用的 streamFn（注入 maxTokens 与 API Key）。 */
export function agentStreamFn(model: Model<any>, context: any, options?: any): any {
  return models.streamSimple(model, context, {
    ...(options || {}),
    maxTokens: options?.maxTokens ?? config.agentMaxOutputTokens,
    ...(config.upstreamKey ? { apiKey: config.upstreamKey } : {})
  })
}

export { models }
