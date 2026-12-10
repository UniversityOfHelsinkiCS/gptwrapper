import type { PriceField } from '../../../shared/azurePricing'

export const PRICING_PAGE_URL = 'https://azure.microsoft.com/en-us/pricing/details/azure-openai/'

const REGION = 'sweden-central'

export const FETCH_TIMEOUT_MS = 30_000

export type PageRowPrices = Partial<Record<PriceField, number>>

const FIELD_LABELS: Record<string, PriceField> = {
  Input: 'input',
  'Cached Input': 'cachedInput',
  'Cache writes': 'cacheWrite',
  'Cache writes (30 min)': 'cacheWrite',
  Output: 'output',
}

const decode = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x2F;/g, '/')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim()

const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g
const PRICE = /([A-Za-z][\w ()]*?):\s*<span class='price-data[^']*'\s+data-amount='([^']*)'/g

const parseCell = (cell: string): PageRowPrices => {
  const prices: PageRowPrices = {}
  for (const [, label, amount] of cell.matchAll(PRICE)) {
    const field = FIELD_LABELS[label.trim()]
    const price = (JSON.parse(amount) as { regional?: Record<string, number> }).regional?.[REGION]
    if (field && price !== undefined && !(field in prices)) prices[field] = price
  }
  return prices
}

type PricingPage = { rows: Map<string, PageRowPrices>; eurPerUsd: number | null }

const EUR_RATE = /"eur":\{[^}]*"modernConversion":([0-9.]+)/

export const parsePricingPage = (html: string): PricingPage => {
  const rate = html.match(EUR_RATE)
  return { rows: parseRows(html), eurPerUsd: rate ? Number(Number(rate[1]).toFixed(6)) : null }
}

const parseRows = (html: string): Map<string, PageRowPrices> => {
  const rows = new Map<string, PageRowPrices>()
  for (const row of html.split(/<tr[\s>]/).slice(1)) {
    const [label, prices] = [...row.matchAll(CELL)].map(([, cell]) => cell)
    if (label === undefined || prices === undefined || label.includes('<')) continue
    const name = decode(label)
    const parsed = parseCell(prices)
    if (!rows.has(name) && Object.keys(parsed).length > 0) rows.set(name, parsed)
  }
  if (rows.size === 0) throw new Error('No prices found on the Azure pricing page')
  return rows
}

export const fetchPricingPage = async (): Promise<PricingPage> => {
  const res = await fetch(PRICING_PAGE_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Azure pricing page responded ${res.status}`)
  return parsePricingPage(await res.text())
}
