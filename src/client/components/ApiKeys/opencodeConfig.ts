import { FREE_MODEL, type ModelConfig, ModelProvider, PUBLIC_URL, validModels } from '@config'

export const API_KEY_PLACEHOLDER = 'YOUR_API_KEY'

const reasoningSettings = ({ reasoning, supportedEfforts = [] }: ModelConfig) => {
  if (!reasoning && supportedEfforts.length === 0) return { reasoning: false, reasoning_options: [], variants: {} }

  return {
    reasoning: true,
    interleaved: { field: 'reasoning_content' },
    ...(reasoning?.effort && { options: { reasoningEffort: reasoning.effort } }),
    reasoning_options: [{ type: 'effort', values: supportedEfforts }],
    variants: Object.fromEntries(supportedEfforts.map((effort) => [effort, { reasoningEffort: effort }])),
  }
}

const toOpencodeModel = (model: ModelConfig) => ({
  name: model.displayName,
  limit: { context: model.context, output: model.outputLimit },
  tool_call: true,
  ...(model.supportedParameters && { temperature: model.supportedParameters.includes('temperature') }),
  ...reasoningSettings(model),
})

// Models from GET /api/external/v1/models, without Gemini (Vertex)
export const buildOpencodeConfig = (baseURL: string, apiKey: string) => ({
  $schema: 'https://opencode.ai/config.json',
  model: `currechat/${FREE_MODEL}`,
  provider: {
    currechat: {
      npm: '@ai-sdk/openai-compatible',
      name: 'CurreChat',
      options: { baseURL, apiKey },
      models: Object.fromEntries(
        validModels
          .filter((model) => model.enabled && model.name !== 'mock' && model.provider !== ModelProvider.Vertex)
          .map((model) => [model.name, toOpencodeModel(model)]),
      ),
    },
  },
})

export const downloadOpencodeConfig = (apiKey: string) => {
  const baseURL = `${window.location.origin}${PUBLIC_URL}/api/external/v1`
  const blob = new Blob([`${JSON.stringify(buildOpencodeConfig(baseURL, apiKey), null, 2)}\n`], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'opencode.json'
  link.click()
  // Revoking synchronously can cancel the download in Safari and older Firefox
  setTimeout(() => URL.revokeObjectURL(url), 0)
}