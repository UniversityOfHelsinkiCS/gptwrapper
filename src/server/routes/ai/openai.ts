import { DEFAULT_VERTEX_LOCATION, getUsageEnforcement, ModelConfig, ModelProvider, validModels, ModelReasoning } from '@config'
import express from 'express'
import { createHash, randomBytes } from 'node:crypto'
import logger from '../../util/logger'
import { AIMessageChunk } from 'langchain'
import { ChatOpenAI } from '@langchain/openai'
import { AZURE_API_KEY, AZURE_RESOURCE, GOOGLE_CLOUD_PROJECT_ID, INFERENCE_API_TOKEN, INFERENCE_API_URL, LB_ID_SALT } from 'src/server/util/config'
import { ChatGoogle } from '@langchain/google'
import { ApiKey, User } from '../../db/models'
import { checkUsage, getUserTokenLimit, incrementUsage } from 'src/server/services/chatInstances/usage'
import { recordModelUsage } from 'src/server/services/chatInstances/modelUsage'
import { getBudgetUsage, isBudgetExhausted } from 'src/server/services/chatInstances/costBudget'
import { callUsage, tokenUsageFromMetadata } from '@shared/usage'
import type { User as UserType } from '../../../shared/user'
import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages"

export const api = express.Router()

const UNLIMITED_MODELS = new Set(["gpt-5-mini", "gpt-6-luna"]) // "DeepSeek-V4-Flash", "gpt-6-luna"
const VERY_UNLIMITED_MODELS = new Set(["gemma-4-26B-A4B"])



/** Responses API reasoning options. The summary is only requested when it is shown to the user. */
export const toOpenAIReasoning = ({ effort, showSummary }: ModelReasoning) => ({ effort, ...(showSummary ? { summary: 'auto' as const } : {}) })

/**
 * The `reasoning` request field goes through `modelKwargs`: ChatOpenAI sends its own `reasoning` option only for
 * model names it knows as reasoning models (`o1…`, `gpt-5…`), so it would silently drop it for gpt-6-* and Toska models.
 */
const openAIReasoningFields = (reasoning?: ModelReasoning) => (reasoning ? { modelKwargs: { reasoning: toOpenAIReasoning(reasoning) } } : {})

/**
 * Gemini thinking options. LangChain turns `reasoningEffort` into `thinkingConfig` with `includeThoughts: true`
 * (and a `thinkingBudget` for Gemini 2.5, `thinkingLevel` for Gemini 3).
 */
export const toGeminiReasoning = ({ effort }: ModelReasoning) => ({ reasoningEffort: effort })

/* Use chat-completions style reasoning for local models, not the responses api style */
const toskaReasoningFields = (reasoning?: ModelReasoning) => (reasoning ? { modelKwargs: { reasoning_effort: reasoning.effort, enable_thinking: true } } : {})





export const getAzureChatOpenAI = (modelConfig: ModelConfig, modelName: string, streaming = true, temperature: number | undefined, topP: number | undefined, _top_k: number | undefined, logprobs: boolean = false, reasoning: ModelReasoning | undefined = undefined, maxCompletionTokens: number | undefined = undefined) =>
    new ChatOpenAI({
        model: modelName,
        configuration: {
            baseURL: `https://${AZURE_RESOURCE}.services.ai.azure.com/openai/v1`
        },
        useResponsesApi: true,
        apiKey: AZURE_API_KEY,
        streaming: streaming,
        temperature,
        topP,
        logprobs: logprobs,
        maxCompletionTokens,
        topLogprobs: 5,
        ...(reasoning && openAIReasoningFields(reasoning)),
    })

export const getVertexModelProvider = (modelConfig: Pick<ModelConfig, 'name' | 'modelRegion'>, streaming = true, temperature, topP, topK, logprobs: boolean = false) => {
    return new ChatGoogle({
        model: modelConfig.name,
        platformType: 'gcp',
        location: modelConfig.modelRegion || DEFAULT_VERTEX_LOCATION,
        temperature: temperature,
        topK: topK,
        topP: topP,
        logprobs: logprobs ? 20 : undefined,
        disableStreaming: !streaming,
        ...(GOOGLE_CLOUD_PROJECT_ID ? { googleAuthOptions: { projectId: GOOGLE_CLOUD_PROJECT_ID } } : {}),
    })
}

export const getToskaProvider = (modelConfig: ModelConfig, streaming = true, temperature: number | undefined, topP: number | undefined, _top_k: number | undefined, logprobs: boolean = false, lbId: string | undefined = undefined, reasoning: ModelReasoning | undefined = undefined, maxCompletionTokens: number | undefined = undefined) => {
    const acualTemperature = temperature != undefined ? temperature : modelConfig.temperature
    return new ChatOpenAI({
        configuration: {
            baseURL: INFERENCE_API_URL + modelConfig.service,
            defaultHeaders: {
                "token": INFERENCE_API_TOKEN,
                ...(lbId != undefined && { "X-LB-Affinity-Id": lbId })
            }
        },
        model: modelConfig.name,
        useResponsesApi: false,
        apiKey: 'none',
        streaming: streaming,
        ...(acualTemperature != undefined && { temperature: acualTemperature }),
        topP,
        logprobs: logprobs,
        ...(logprobs && { topLogprobs: 5 }),
        maxCompletionTokens,
        ...(reasoning && toskaReasoningFields(reasoning)),
        __includeRawResponse: true,
    })
}


const getModel = (modelConfig, streaming, temperature, topP, topK, logprobs, lbId, reasoning, maxCompletionTokens) => {
    switch (modelConfig.provider) {
        case ModelProvider.Azure: {
            return getAzureChatOpenAI(modelConfig, modelConfig.name, streaming, temperature, topP, topK, logprobs, reasoning, maxCompletionTokens)
        }
        case ModelProvider.Vertex: {
            return getVertexModelProvider(modelConfig, streaming, temperature, topP, topK, logprobs)
        }
        case ModelProvider.Toska: {
            return getToskaProvider(modelConfig, streaming, temperature, topP, topK, logprobs, lbId, reasoning, maxCompletionTokens)
        }
        default:
            throw new Error(`Unknown model provider: ${modelConfig.provider}`)
    }
}



// These routes are NOT protected by shibboleth, so be careful and do not trust headers

api.use(async (req: any, res: any, next: any) => {
    if (req.headers.authorization) {

        const key = req.headers.authorization.replace("Bearer ", "")

        const apiKey = await ApiKey.findOne({
            where: { apiKey: key },
        })

        if (apiKey?.userId) {

            const user = await User.findByPk(apiKey?.userId)

            if (user) {
                req.user = user.toJSON()
                req.apikey = apiKey
                next()
                return
            }
        }
    }

    res.status(401).send("Unauthorized")
})


const modelObject = (modelConfig: ModelConfig) => {
    let supported_parameters = ["tools", "tool_choice", "max_completion_tokens", "max_tokens"]
    if (modelConfig.reasoning) {
        supported_parameters.push("reasoning")
    }
    if (modelConfig.supportedEfforts && modelConfig.supportedEfforts.length > 0) {
        supported_parameters.push("reasoning_effort")
    }

    if (modelConfig.supportedParameters) {
        supported_parameters = supported_parameters.concat(modelConfig.supportedParameters)
    }
    return {
        id: modelConfig.name,
        default_parameters: {
            ...(modelConfig.temperature && {temperature: modelConfig.temperature})
        },
        context_length: modelConfig.context,
        top_provider: { max_completion_tokens: modelConfig.outputLimit },
        supported_parameters,
        is_open_weight: modelConfig.tags.includes("open"),
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        name: modelConfig.displayName,
        ...(modelConfig.reasoning && {
            reasoning: {
                mandatory: false,
                default_effort: modelConfig.reasoning.effort,
                default_enabled: false,
                supported_efforts: modelConfig.supportedEfforts ? modelConfig.supportedEfforts : null
            }
        }),
        object: "model",
        created: 0,
        owned_by: "currechat"
    }
}

api.get('/v1/models',
    async (_req, res) => {
        const models = validModels.filter(model => model.name != "mock").map(model => {
            return modelObject(model)
        })

        res.send({
            object: "list",
            data: models
        })
    }
)


api.get('/v1/models/:model',
    async (req, res) => {
        const modelName = req.params.model

        const matching = validModels.find(model => (model.name != "mock") && (model.name == modelName))

        if (!matching) {
            res.status(404).send({
                error: {
                    "code": "model_not_found",
                    "type": "invalid_request_error",
                    "param": null,
                    "message": "Model not found"
                }
            })
            return
        }

        res.send(modelObject(matching))
    }
)

const reasoningText = (msg: any): string => {
    const raw = msg.additional_kwargs?.__raw_response?.choices?.[0]
    const toska = msg.additional_kwargs?.reasoning_content ?? raw?.delta?.reasoning ?? raw?.message?.reasoning
    if (toska) return toska
    if (!Array.isArray(msg.content)) return ''
    return msg.content.map((b: any) => b.type === 'reasoning' ? b.reasoning : b.thought ? b.text ?? '' : '').join('')
}

api.post('/v1/chat/completions',
    async (req, res) => {
        const { model, messages, stream, logprobs, top_p, top_k, temperature, tools, tool_choice, reasoning_effort, enable_thinking, max_tokens,max_completion_tokens } = req.body

        //@ts-expect-error middleware makes sure req.user is defined
        const user = req.user as unknown as UserType

        //@ts-ignore
        const apikey = req.apikey as unknown as ApiKey

        const matching = validModels.find(modelObj => (modelObj.name != "mock") && (modelObj.name == model))

        if (!matching) {
            res.status(404).send({
                error: {
                    "code": "model_not_found",
                    "type": "invalid_request_error",
                    "param": "model",
                    "message": "Model not found"
                }
            })
            return
        }

        const enforcement = getUsageEnforcement()

        if (enforcement === 'cost') {
            // Every model counts against the weekly budget; admins are not limited.
            const budgetUsage = await getBudgetUsage(user)
            if (!user.isAdmin && isBudgetExhausted(budgetUsage)) {
                logger.info(`RATELIMIT: ${user.id}, cost ${budgetUsage.cost} of budget ${budgetUsage.budget.limit}, ${model} over weekly budget`)
                res.status(403).send({
                    error: {
                        "code": "usage_limit_reached",
                        "type": "insufficient_quota",
                        "param": null,
                        "message": "Usage limit reached, the weekly budget resets every monday"
                    }
                })
                return
            }
        }
        else if (UNLIMITED_MODELS.has(model)) {
            if (!checkUsage(user, user.usage ?? 0, await getUserTokenLimit(user) + 3000000)) {
                logger.info(`RATELIMIT: ${user.id}, ${user.usage}, ${model} limited for "unlimited" model`)
                res.status(429).send({
                    error: {
                        "code": "slow_down",
                        "type": "rate_limit_error",
                        "param": null,
                        "message": "Token limit exceeded on model, limits automatically reset on every monday"
                    }
                })
                return
            }
        }
        else if (VERY_UNLIMITED_MODELS.has(model)) {
            if (!checkUsage(user, user.usage ?? 0, await getUserTokenLimit(user) + 20000000)) {
                logger.info(`RATELIMIT: ${user.id}, ${user.usage}, ${model} limited for "very unlimited" model`)
                res.status(429).send({
                    error: {
                        "code": "slow_down",
                        "type": "rate_limit_error",
                        "param": null,
                        "message": "Token limit exceeded on model, limits automatically reset on every monday"
                    }
                })
                return
            }
        }
        else {
            if (!checkUsage(user, user.usage ?? 0, await getUserTokenLimit(user))) {
                logger.info(`RATELIMIT: ${user.id}, ${user.usage}, ${model} limited for normal models`)
                res.status(429).send({
                    error: {
                        "code": "slow_down",
                        "type": "rate_limit_error",
                        "param": null,
                        "message": "Token limit exceeded on model, limits automatically reset on every monday"
                    }
                })
                return
            }
        }

        if (!messages || !Array.isArray(messages) || messages.length === 0) {
            res.status(400).send({
                error: {
                    "code": "missing_required_parameter",
                    "type": "invalid_request_error",
                    "param": "messages",
                    "message": "Messages is required"
                }
            })
            return
        }

        const id = "chatcmpl-" + randomBytes(8).toString("hex");
        const created = Math.floor(Date.now() / 1000);

        const reasoning = (reasoning_effort || enable_thinking) ? { effort: reasoning_effort ? reasoning_effort : (matching.supportedEfforts && matching.supportedEfforts?.length > 0) ? matching.reasoning?.effort : undefined, enable_thinking: true, showSummary: true } : undefined

        if (!matching.supportedEfforts && !matching.reasoning && reasoning) {
            // no reasoning on the model
            res.status(400).send({
                error: {
                    "code": "invalid_parameter",
                    "type": "invalid_request_error",
                    "param": enable_thinking ? "enable_thinking" : "reasoning_effort",
                    "message": "Model does not support reasoning"
                }
            })
            return
        }


        if (reasoning && !matching?.supportedEfforts?.includes(reasoning?.effort)) {
            // unsupported reasoning effort
            res.status(400).send({
                error: {
                    "code": "invalid_parameter",
                    "type": "invalid_request_error",
                    "param": "reasoning_effort",
                    "message": "Model does not support requested reasoning effort"
                }
            })
            return
        }

        let maxTokens = max_completion_tokens ?? max_tokens

        if (maxTokens > matching.outputLimit) {
            // max tokens higher than possible
            logger.info(`Requested too high output limit ${matching.name}, ${matching.outputLimit}, ${maxTokens}, ${user.username}`)
            maxTokens = matching.outputLimit
        }

        const lbId = createHash('sha256').update(LB_ID_SALT + "__" + user.id).digest('hex')

        const chatModel = getModel(matching, stream, temperature, top_p, top_k, logprobs, lbId, reasoning, maxTokens)

        let runnable: any = chatModel

        // pass the requested tools through to model
        if (Array.isArray(tools) && tools.length > 0) {
            runnable = chatModel.bindTools(tools, tool_choice ? { tool_choice } : undefined)
        }

        if (stream) {
            res.set({
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                Connection: "keep-alive",
            });
            res.flushHeaders()
            res.socket?.setNoDelay(true)
        }

        // utility used for sending stream chunks
        const send = (delta, finish_reason: any = null) =>
            res.write(
                "data: " +
                JSON.stringify({
                    id,
                    object: "chat.completion.chunk",
                    created,
                    model,
                    choices: [{ index: 0, delta, finish_reason }],
                }) +
                "\n\n"
            );


        const safeParse = (s: string) => { try { return JSON.parse(s || "{}") } catch { return {} } }

        const toLangChain = (m: any) => {
            switch (m.role) {
                case "system":
                case "developer":
                    return new SystemMessage({ content: m.content })
                case "assistant":
                    return new AIMessage({
                        content: m.content ?? "",
                        tool_calls: (m.tool_calls ?? []).map((tc: any) => ({
                            id: tc.id,
                            name: tc.function.name,
                            args: safeParse(tc.function.arguments),
                            type: "tool_call" as const,
                        })),
                    })
                case "tool":
                    return new ToolMessage({ content: m.content, tool_call_id: m.tool_call_id })
                default:
                    return new HumanMessage({ content: m.content })
            }
        }


        let full: AIMessageChunk | undefined;
        let fullReasoning: string | undefined;

        let textLength = 0

        let sentRole = false

        try {
            const upstream = await runnable.stream(messages.map(toLangChain))

            for await (const chunk of upstream) {
                const delta: any = {}
                if (!sentRole) { delta.role = "assistant"; sentRole = true }
                if (chunk.text) delta.content = chunk.text

                if (chunk.tool_call_chunks?.length) {
                    delta.tool_calls = chunk.tool_call_chunks.map((tc: any) => ({
                        index: tc.index ?? 0,
                        ...(tc.id ? { id: tc.id, type: "function" } : {}),
                        function: {
                            ...(tc.name ? { name: tc.name } : {}),
                            arguments: tc.args ?? "",
                        },
                    }))
                }

                const thought = reasoningText(chunk)
                if (thought) { delta.reasoning_content = thought; if (fullReasoning == undefined) { fullReasoning = "" }; fullReasoning += thought }
                delete chunk.additional_kwargs.__raw_response

                if (stream) send(delta)
                if (chunk?.text) textLength += chunk.text.length
                full = full ? full.concat(chunk) : chunk;
            }
        }
        catch (e) {
            if (stream) {
                res.write("data: " + JSON.stringify({
                    object: 'error',
                    error: {
                        type: 'overloaded_error',
                        message: 'Upstream provider overloaded'
                    }
                }) + '\n\n')
                res.end()
            }
            else {
                res.status(429).send({
                    error: {
                        "code": "slow_down",
                        "type": "rate_limit_error",
                        "param": null,
                        "message": "Upstream error"
                    }
                })
            }
            logger.error(`User ${user.id} encountered upstream error ${JSON.stringify(e)}`)
            return

        }

        let tokens = 0
        const tokenDetails = {}
        if (full?.usage_metadata) {
            if (full?.usage_metadata?.output_tokens) {
                tokens += full?.usage_metadata.output_tokens
                tokenDetails["output"] = full?.usage_metadata.output_tokens
            }
            if (full?.usage_metadata?.input_tokens) {
                tokens += full?.usage_metadata.input_tokens
                tokenDetails["input"] = full?.usage_metadata.input_tokens
            }

            // Discount 70% of cached token read from total usage
            if (full?.usage_metadata?.input_token_details?.cache_read) {
                tokens -= Math.round(full?.usage_metadata?.input_token_details?.cache_read * 0.70)
                tokenDetails["read_cache"] = full?.usage_metadata?.input_token_details?.cache_read
            }

        }
        if (tokens <= 0) {
            logger.error(`Fallback token count on user ${user.id} and model ${model}`)
            tokens = textLength
        }

        const logData = {
            type: "api",
            keyname: apikey.name ? apikey.name : "<unnamed>",
            username: user.username,
            userid: user.id,
            model: model,
            tokens: tokens,
            output: tokenDetails["output"] ? tokenDetails["output"] : "null",
            input: tokenDetails["input"] ? tokenDetails["input"] : "null",
            read_cache: tokenDetails["read_cache"] ? tokenDetails["read_cache"] : "null",
            user_agent: req.headers['user-agent'],
            ip: req.headers['x-forwarded-for'],
            stream, logprobs, top_p, top_k, temperature
        };

        logger.info(JSON.stringify(logData))

        await incrementUsage(user, tokens)

        // Same fallback as the token count: without usage metadata, the answer's length counts as output.
        const hasUsageMetadata = !!(full?.usage_metadata?.input_tokens || full?.usage_metadata?.output_tokens)
        const tokenUsage = hasUsageMetadata ? tokenUsageFromMetadata(full?.usage_metadata) : { ...tokenUsageFromMetadata(undefined), output: textLength }
        try {
            await recordModelUsage({ userId: user.id, usage: callUsage(matching.name, tokenUsage) })
        } catch (error) {
            // Under cost enforcement this usage goes unbilled.
            const unbilled = enforcement === 'cost' ? ', usage not billed' : ''
            logger.error(`Failed to record model usage of user ${user.id}${unbilled}: ${error instanceof Error ? error.message : error}`)
        }

        const hasToolCalls = (full?.tool_calls?.length ?? 0) > 0
        const finishReason = hasToolCalls ? "tool_calls" : "stop"

        if (stream) {
            send({}, finishReason)
            res.write("data: [DONE]\n\n")
            return res.end()
        }
        else {
            const message: any = {
                role: "assistant",
                content: typeof full?.content === "string"
                    ? full.content
                    : (full?.content ?? []).map((b: any) => b.text ?? "").join(""),
                ...(fullReasoning && { reasoning: fullReasoning }),
                refusal: null,
            }
            if (hasToolCalls) {
                message.content = message.content || null
                message.tool_calls = full!.tool_calls!.map(tc => ({
                    id: tc.id,
                    type: "function",
                    function: { name: tc.name, arguments: JSON.stringify(tc.args) },
                }))
            }

            res.send({
                id,
                object: 'chat.completion',
                created,
                model,
                choices: [{ index: 0, message, finish_reason: finishReason }],
                usage: {
                    prompt_tokens: full?.usage_metadata?.input_tokens ? full?.usage_metadata?.input_tokens : 0,
                    completion_tokens: full?.usage_metadata?.output_tokens ? full?.usage_metadata?.output_tokens : 0,
                    total_tokens: tokens,
                    prompt_tokens_details: { cached_tokens: full?.usage_metadata?.input_token_details?.cache_read ? full?.usage_metadata?.input_token_details?.cache_read : 0 },
                    completion_tokens_details: { reasoning_tokens: full?.usage_metadata?.output_token_details?.reasoning ?? 0 }
                }
            })
        }
    }
)