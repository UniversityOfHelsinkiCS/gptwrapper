import { getModelPrice, type ModelPrice, type ModelRates, models, PRICE_BLEND_WEIGHTS } from '@config'
import type { Locales } from './types'

/** Tokens of one model by type. `input` is uncached input only: cached reads and cache writes are counted separately. */
export type TokenUsage = {
  input: number
  cachedInput: number
  cacheWrite: number
  output: number
}

/** Token usage by model name. Stored as token counts; the cost is always computed from the current config prices. */
export type ModelUsage = Record<string, TokenUsage>

/** Response of the admin reset of all weekly usage: how many users and course usage rows had usage this week. */
export type ResetAllUsageResponse = { users: number; courseUsages: number }

export const TOKEN_TYPES = ['input', 'cachedInput', 'cacheWrite', 'output'] as const

export const emptyTokenUsage = (): TokenUsage => ({ input: 0, cachedInput: 0, cacheWrite: 0, output: 0 })

/** Sum of two token usages of one model. Missing token types in `b` count as 0. */
export const addTokenUsage = (a: TokenUsage, b: Partial<TokenUsage>): TokenUsage =>
  Object.fromEntries(TOKEN_TYPES.map((type) => [type, a[type] + (b[type] ?? 0)])) as TokenUsage

/** Sum of two usages. Missing token types count as 0, so partial entries in stored jsonb are fine. */
export const mergeUsage = (a: ModelUsage, b: ModelUsage): ModelUsage => {
  const merged: ModelUsage = {}
  for (const [model, tokens] of [...Object.entries(a), ...Object.entries(b)]) {
    merged[model] = addTokenUsage(merged[model] ?? emptyTokenUsage(), tokens)
  }
  return merged
}

/** Usage key suffix of a model's long-context calls, which are priced with `price.longContext`. */
export const LONG_CONTEXT_SUFFIX = ':long'

/**
 * The usage of one model call, under `<model>:long` when the model has long-context rates and the call's input
 * (uncached, cached and cache writes) exceeds their threshold, otherwise under the model name.
 */
export const callUsage = (model: string, tokens: TokenUsage): ModelUsage => {
  const longContext = getModelPrice(model)?.longContext
  const input = tokens.input + tokens.cachedInput + tokens.cacheWrite
  const key = longContext && input > longContext.threshold ? `${model}${LONG_CONTEXT_SUFFIX}` : model
  return { [key]: tokens }
}

/** Price used for a model that is not in the config at all: the highest price of every type, so it is never free. */
const highestPrice = (): Required<ModelRates> => {
  const prices = models.map((model) => model.price)
  const max = (pick: (price: ModelPrice) => number) => Math.max(...prices.map(pick))
  return {
    input: max((price) => price.input),
    cachedInput: max((price) => price.cachedInput),
    cacheWrite: max((price) => price.cacheWrite ?? price.input),
    output: max((price) => price.output),
  }
}

/** The model name of a usage key and whether it is the model's long-context key. */
export const parseUsageKey = (key: string): { model: string; longContext: boolean } =>
  key.endsWith(LONG_CONTEXT_SUFFIX) ? { model: key.slice(0, -LONG_CONTEXT_SUFFIX.length), longContext: true } : { model: key, longContext: false }

/** The rates of a usage key: the long-context rates for a `:long` key, the model's normal rates otherwise. */
const ratesOf = (key: string): ModelRates => {
  const { model, longContext } = parseUsageKey(key)
  const price = getModelPrice(model)
  return (longContext ? price?.longContext : undefined) ?? price ?? highestPrice()
}

/** Cost of a usage in €, with the config prices (per 1M tokens). Cache writes cost the input price unless priced separately. */
export const usageCost = (usage: ModelUsage): number => {
  let cost = 0
  for (const [key, tokens] of Object.entries(usage)) {
    const rates = ratesOf(key)
    cost +=
      ((tokens.input ?? 0) * rates.input +
        (tokens.cachedInput ?? 0) * rates.cachedInput +
        (tokens.cacheWrite ?? 0) * (rates.cacheWrite ?? rates.input) +
        (tokens.output ?? 0) * rates.output) /
      1_000_000
  }
  return cost
}

/** The token counts of LangChain's `usage_metadata` that usage is built from. */
export type UsageMetadataLike = {
  input_tokens?: number
  output_tokens?: number
  input_token_details?: { cache_read?: number; cache_creation?: number }
}

/**
 * Token usage of one model call from LangChain's `usage_metadata`. Its `input_tokens` includes cache reads and cache
 * writes, so they are taken out of `input` to count every token once.
 */
export const tokenUsageFromMetadata = (metadata: UsageMetadataLike | undefined): TokenUsage => {
  const cachedInput = metadata?.input_token_details?.cache_read ?? 0
  const cacheWrite = metadata?.input_token_details?.cache_creation ?? 0
  return {
    input: Math.max(0, (metadata?.input_tokens ?? 0) - cachedInput - cacheWrite),
    cachedInput,
    cacheWrite,
    output: metadata?.output_tokens ?? 0,
  }
}

/** A course that raises its members' weekly budget */
export type BudgetBonus = {
  courseId: string
  name: Locales
  percent: number
}

/** A user's weekly budget in €: `limit = base × (1 + (Σ course bonus percent + user bonus percent) / 100)` */
export type UserBudget = {
  limit: number
  base: number
  bonuses: BudgetBonus[]
  /** The admin-given bonus of the user, in percent; null without one */
  userBonusPercent: number | null
}

/** The model the price indicator compares other models with (×1). */
export const PRICE_BASELINE_MODEL = 'gpt-6-luna'

/** A model's input, cached input and output prices blended into one €/1M number with `PRICE_BLEND_WEIGHTS`. */
export const blendedPrice = (price: ModelPrice): number => {
  const { input, cachedInput, output } = PRICE_BLEND_WEIGHTS
  return (price.input * input + price.cachedInput * cachedInput + price.output * output) / (input + cachedInput + output)
}

/** Multiplier rounded for display: a whole number from 1 up, one decimal below 1. */
export const roundPriceMultiplier = (multiplier: number): number => (multiplier >= 1 ? Math.round(multiplier) : Math.round(multiplier * 10) / 10)

/** How expensive a price is relative to the baseline model, rounded for display. */
export const priceMultiplier = (price: ModelPrice): number => {
  const baseline = getModelPrice(PRICE_BASELINE_MODEL)
  if (!baseline) throw new Error(`Price baseline model ${PRICE_BASELINE_MODEL} is not configured`)
  return roundPriceMultiplier(blendedPrice(price) / blendedPrice(baseline))
}

/** Price indicator of a configured model, or undefined for an unknown model or the mock. */
export const modelPriceIndicator = (modelName: string): { multiplier: number } | undefined => {
  const price = getModelPrice(modelName)
  if (!price || modelName === 'mock') return undefined
  return { multiplier: priceMultiplier(price) }
}

/** One user's weekly usage under the old token system next to the cost system (admin shadow comparison). */
export type UsageComparisonRow = {
  userId: string
  username: string
  firstNames: string | null
  lastName: string | null
  /** Old weekly tokens (`User.usage`), its limit and percent of the limit */
  tokenUsage: number
  tokenLimit: number
  tokenPercent: number
  /** Weekly cost in € (`usageCost(weeklyModelUsage)`), the budget and percent of the budget limit */
  cost: number
  budget: UserBudget
  costPercent: number
}

export const USAGE_COMPARISON_SORT_KEYS = ['costPercent', 'tokenPercent'] as const
export type UsageComparisonSortKey = (typeof USAGE_COMPARISON_SORT_KEYS)[number]
export type SortOrder = 'asc' | 'desc'

/**
 * Response of `GET /api/admin/usage-comparison?orderBy&order&limit&offset`: one page of the users with usage this week,
 * sorted by `orderBy` (default `costPercent`) in `order` (default `desc`), and the number of all such users.
 */
export type UsageComparisonResponse = {
  results: UsageComparisonRow[]
  count: number
  /** Figures over all users with usage this week, not only the page */
  summary: {
    /** This week's cost in € */
    totalCost: number
    /** Median of the users' cost % of their budget; 0 without any users */
    medianCostPercent: number
  }
}

/** User status under `USAGE_ENFORCEMENT=tokens`: weekly tokens of the general chat or of the requested course. */
export type TokenUserStatus = {
  mode: 'tokens'
  usage: number
  limit: number
}

/** User status under `USAGE_ENFORCEMENT=cost`: the weekly cost and budget in €, the same in every chat. */
export type CostUserStatus = {
  mode: 'cost'
  /** Weekly cost in € */
  usage: number
  /** Weekly budget limit in € (`budget.limit`) */
  limit: number
  budget: UserBudget
  /** ISO time of the next weekly usage reset */
  resetsAt: string
}

/** Response of `GET /api/users/status` and `GET /api/users/status/:courseId` */
export type UserStatusResponse = TokenUserStatus | CostUserStatus
