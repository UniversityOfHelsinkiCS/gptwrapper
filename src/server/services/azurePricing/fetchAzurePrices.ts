import type { AzurePriceTags, ModelConfig } from '@config'
import type { AzurePrices } from '../../../shared/azurePricing'
import { LONG_CONTEXT_SUFFIX, TOKEN_TYPES } from '../../../shared/usage'
import { FETCH_TIMEOUT_MS, fetchPricingPage, type PageRowPrices } from './fetchPricingPage'

const PRICES_URL = 'https://prices.azure.com/api/retail/prices'

// The same meter names exist in US regions with US Data Zone prices, so the query always names the region.
const AZURE_PRICE_REGION = 'swedencentral'

type PriceItem = {
  meterName: string
  retailPrice: number
  unitOfMeasure: string
  tierMinimumUnits: number
}

type PricesPage = {
  Items: PriceItem[]
  NextPageLink: string | null
}

const UNIT_TOKENS: Record<string, number> = { '1K': 1_000, '1M': 1_000_000 }

const PRICE_DECIMALS = 4

// The price list refuses (400) a filter with more than about 16 `or` conditions.
const CONDITIONS_PER_REQUEST = 10

type FetchedModelPrice = {
  modelName: string
  prices: AzurePrices
  missingMeters: string[]
}

type FetchedPrices = {
  models: FetchedModelPrice[]
  eurPerUsd: number | null
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

const fetchPriceItems = async (conditions: string[]): Promise<PriceItem[]> => {
  const filter = `armRegionName eq ${quote(AZURE_PRICE_REGION)} and type eq 'Consumption' and (${conditions.join(' or ')})`
  const params = new URLSearchParams({ currencyCode: 'USD', $filter: filter })

  const items: PriceItem[] = []
  let url: string | null = `${PRICES_URL}?${params}`
  while (url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`Azure price list responded ${res.status}`)
    const page = (await res.json()) as PricesPage
    items.push(...page.Items)
    url = page.NextPageLink
  }

  return items
}

const fetchInBatches = async (conditions: string[]): Promise<PriceItem[]> => {
  const batches: string[][] = []
  for (let i = 0; i < conditions.length; i += CONDITIONS_PER_REQUEST) batches.push(conditions.slice(i, i + CONDITIONS_PER_REQUEST))
  const items = (await Promise.all(batches.map(fetchPriceItems))).flat()
  // Tiered meters start at tier 0; a meter listed under several products has the same price in each.
  return items.filter((item) => item.tierMinimumUnits === 0 && UNIT_TOKENS[item.unitOfMeasure])
}

const perMillion = (item: PriceItem) => Number(((item.retailPrice * 1_000_000) / UNIT_TOKENS[item.unitOfMeasure]).toFixed(PRICE_DECIMALS))

const fetchMeters = async (meterNames: string[]): Promise<Map<string, PriceItem>> => {
  if (meterNames.length === 0) return new Map()
  const items = await fetchInBatches(meterNames.map((name) => `meterName eq ${quote(name)}`))
  return new Map(items.map((item) => [item.meterName, item]))
}

const fromPage = (row: string, rows: Map<string, PageRowPrices>): Omit<FetchedModelPrice, 'modelName'> => {
  const pagePrices = rows.get(row)
  if (!pagePrices) return { prices: {}, missingMeters: [row] }

  const prices: AzurePrices = {}
  for (const field of TOKEN_TYPES) {
    const price = pagePrices[field]
    if (price !== undefined) prices[field] = { price, source: row }
  }
  return { prices, missingMeters: [] }
}

const fromMeters = (tags: AzurePriceTags, usdByMeter: Map<string, PriceItem>): Omit<FetchedModelPrice, 'modelName'> => {
  const prices: AzurePrices = {}
  const missingMeters: string[] = []
  for (const field of TOKEN_TYPES) {
    const meterName = tags[field]
    if (!meterName) continue
    const item = usdByMeter.get(meterName)
    if (item) prices[field] = { price: perMillion(item), source: meterName }
    else missingMeters.push(meterName)
  }
  return { prices, missingMeters }
}

export const fetchAzurePrices = async (modelConfigs: ModelConfig[]): Promise<FetchedPrices> => {
  const checked = modelConfigs.filter((model) => model.AzurePricePageRow || model.AzurePriceTags)
  if (checked.length === 0) return { models: [], eurPerUsd: null }
  const meterNames = [...new Set(checked.flatMap((model) => (model.AzurePricePageRow ? [] : Object.values(model.AzurePriceTags ?? {}))))]

  const [page, usdByMeter] = await Promise.all([fetchPricingPage(), fetchMeters(meterNames)])

  return {
    eurPerUsd: page.eurPerUsd,
    models: checked.flatMap((model) => [
      {
        modelName: model.name,
        ...(model.AzurePricePageRow ? fromPage(model.AzurePricePageRow, page.rows) : fromMeters(model.AzurePriceTags ?? {}, usdByMeter)),
      },
      ...(model.AzurePricePageLongContextRow
        ? [{ modelName: `${model.name}${LONG_CONTEXT_SUFFIX}`, ...fromPage(model.AzurePricePageLongContextRow, page.rows) }]
        : []),
    ]),
  }
}
