import { TOKEN_TYPES } from './usage'

export type PriceField = (typeof TOKEN_TYPES)[number]

export type AzureMeterPrice = { price: number; source: string }

export type AzurePrices = Partial<Record<PriceField, AzureMeterPrice>>

export type PriceChange = { field: PriceField; azure: AzureMeterPrice; baselinePrice: number }

/** A field without a baseline price counts as 0, so any Azure price for it is a change. */
const baselinePriceOf = (baseline: AzurePrices | null | undefined, field: PriceField) => baseline?.[field]?.price ?? 0

export const isPriceChanged = (azure: AzureMeterPrice, baseline: AzurePrices | null | undefined, field: PriceField) =>
  azure.price !== baselinePriceOf(baseline, field)

export const priceChanges = (azurePrices: AzurePrices | null | undefined, baseline: AzurePrices | null | undefined): PriceChange[] =>
  TOKEN_TYPES.flatMap((field) => {
    const azure = azurePrices?.[field]
    return azure && isPriceChanged(azure, baseline, field) ? [{ field, azure, baselinePrice: baselinePriceOf(baseline, field) }] : []
  })

export type AzureModelPrice = {
  modelName: string
  displayName: string
  longContext: boolean
  enabled: boolean
  meteredFields: PriceField[]
  azurePrice: AzurePrices | null
  baseline: AzurePrices | null
  missingMeters: string[]
}

export type AzurePricesResponse = {
  fetchedAt: string | null
  stale: boolean
  eurPerUsd: number | null
  models: AzureModelPrice[]
}

export type AzurePriceAlert = {
  id: string
  displayName: string
  longContext: boolean
  priceField: PriceField
  baselinePrice: number
  azurePrice: number
  eurPerUsd: number | null
}
