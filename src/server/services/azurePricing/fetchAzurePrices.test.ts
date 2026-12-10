// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { models, ModelProvider, type ModelConfig } from '@config'
import { fetchAzurePrices } from './fetchAzurePrices'
import { PRICING_PAGE_URL } from './fetchPricingPage'

const model = (name: string, overrides: Partial<ModelConfig>): ModelConfig => ({
  name,
  enabled: true,
  price: { input: 1, cachedInput: 0.1, output: 4 },
  displayName: name,
  context: 1000,
  outputLimit: 100,
  provider: ModelProvider.Azure,
  tags: [],
  ...overrides,
})

const item = (meterName: string, retailPrice: number, unitOfMeasure = '1M', tierMinimumUnits = 0) => ({
  meterName,
  retailPrice,
  unitOfMeasure,
  tierMinimumUnits,
})

const apiPage = (items: unknown[], NextPageLink: string | null = null) => ({ ok: true, json: async () => ({ Items: items, NextPageLink }) }) as Response

const amount = (price: number) => `<span class='price-data '  data-amount='{"regional":{"sweden-central":${price}}}'></span>`

const currencyData = `<script>global.currencyData = {"eur":{"name":"EUR","modernConversion":0.8977063602}};</script>`

const pricingPage = {
  ok: true,
  text: async () => `${currencyData}<tr><td>Sol DZ</td><td>Input: ${amount(2.4)}<br />Output: ${amount(12)}</td></tr>`,
} as Response

const fetchMock = vi.fn<typeof fetch>()

const isPage = (url: unknown) => String(url) === PRICING_PAGE_URL

const apiCalls = () => fetchMock.mock.calls.filter(([url]) => !isPage(url))

const respond = (items: unknown[]) => fetchMock.mockImplementation(async (url) => (isPage(url) ? pricingPage : apiPage(items)))

describe('fetchAzurePrices', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('pricing page', () => {
    test("takes the prices of the configured row in USD and the page's EUR rate", async () => {
      respond([])

      const { models: fetched, eurPerUsd } = await fetchAzurePrices([model('sol', { AzurePricePageRow: 'Sol DZ' })])

      expect(eurPerUsd).toBe(0.897706)
      expect(fetched).toEqual([
        { modelName: 'sol', prices: { input: { price: 2.4, source: 'Sol DZ' }, output: { price: 12, source: 'Sol DZ' } }, missingMeters: [] },
      ])
      expect(apiCalls()).toEqual([])
    })

    test('reports a row that is not on the page', async () => {
      respond([])

      const { models: fetched } = await fetchAzurePrices([model('sol', { AzurePricePageRow: 'Sol Data Zone' })])

      expect(fetched[0].prices).toEqual({})
      expect(fetched[0].missingMeters).toEqual(['Sol Data Zone'])
    })

    test('checks the long context row as <model>:long and reports it when missing', async () => {
      respond([])

      const { models: fetched } = await fetchAzurePrices([
        model('sol', { AzurePricePageRow: 'Sol DZ', AzurePricePageLongContextRow: 'Sol DZ' }),
        model('luna', { AzurePricePageRow: 'Sol DZ', AzurePricePageLongContextRow: 'Luna (long context) DZ' }),
      ])

      expect(fetched.map((m) => [m.modelName, m.prices.input?.price, m.missingMeters])).toEqual([
        ['sol', 2.4, []],
        ['sol:long', 2.4, []],
        ['luna', 2.4, []],
        ['luna:long', undefined, ['Luna (long context) DZ']],
      ])
    })

    test('throws when the page responds with an error', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 503 } as Response)

      await expect(fetchAzurePrices([model('sol', { AzurePricePageRow: 'Sol DZ' })])).rejects.toThrow('503')
    })
  })

  describe('price list meters', () => {
    test('converts 1K and 1M meters to USD per 1M tokens', async () => {
      respond([item('a inp', 1.375), item('a out', 0.011, '1K')])

      const { models: fetched } = await fetchAzurePrices([model('a', { AzurePriceTags: { input: 'a inp', output: 'a out' } })])

      expect(fetched[0].prices).toEqual({ input: { price: 1.375, source: 'a inp' }, output: { price: 11, source: 'a out' } })
      expect(fetched[0].missingMeters).toEqual([])
    })

    test('queries the region, Consumption prices and the configured meters, in USD', async () => {
      respond([])

      await fetchAzurePrices([model('a', { AzurePriceTags: { input: "it's inp" } })])

      expect(apiCalls()).toHaveLength(1)
      const url = new URL(String(apiCalls()[0][0]))
      expect(url.searchParams.get('currencyCode')).toBe('USD')
      expect(url.searchParams.get('$filter')).toBe("armRegionName eq 'swedencentral' and type eq 'Consumption' and (meterName eq 'it''s inp')")
    })

    test('follows the next page links', async () => {
      fetchMock.mockImplementation(async (url) => {
        if (isPage(url)) return pricingPage
        if (String(url) === 'https://prices.azure.com/next') return apiPage([item('a out', 4)])
        return apiPage([item('a inp', 1)], 'https://prices.azure.com/next')
      })

      const { models: fetched } = await fetchAzurePrices([model('a', { AzurePriceTags: { input: 'a inp', output: 'a out' } })])

      expect(fetched[0].prices).toEqual({ input: { price: 1, source: 'a inp' }, output: { price: 4, source: 'a out' } })
    })

    test('splits many meters into several requests', async () => {
      respond([])
      const fields = ['input', 'cachedInput', 'cacheWrite', 'output']

      await fetchAzurePrices(['a', 'b', 'c'].map((name) => model(name, { AzurePriceTags: Object.fromEntries(fields.map((f) => [f, `${name} ${f}`])) })))

      expect(apiCalls()).toHaveLength(2)
    })

    test('reports meters that are missing, tiered above 0 or in an unknown unit', async () => {
      respond([item('a inp', 1, '1M', 1000), item('a out', 4, '1 Hour')])

      const { models: fetched } = await fetchAzurePrices([model('a', { AzurePriceTags: { input: 'a inp', cachedInput: 'a cached', output: 'a out' } })])

      expect(fetched[0].prices).toEqual({})
      expect(fetched[0].missingMeters).toEqual(['a inp', 'a cached', 'a out'])
    })

    test('throws when the price list responds with an error', async () => {
      fetchMock.mockImplementation(async (url) => (isPage(url) ? pricingPage : ({ ok: false, status: 400 } as Response)))

      await expect(fetchAzurePrices([model('a', { AzurePriceTags: { input: 'a inp' } })])).rejects.toThrow('400')
    })
  })

  test('uses the page for a model with a row and the price list for the others', async () => {
    respond([item('m inp', 2)])

    const result = await fetchAzurePrices([model('sol', { AzurePricePageRow: 'Sol DZ' }), model('mistral', { AzurePriceTags: { input: 'm inp' } })])

    expect(result.models.map((m) => [m.modelName, m.prices.input?.price])).toEqual([
      ['sol', 2.4],
      ['mistral', 2],
    ])
    expect(result.eurPerUsd).toBe(0.897706)
  })

  test('skips models without a row or meters and makes no request when none has them', async () => {
    expect(await fetchAzurePrices([model('a', {})])).toEqual({ models: [], eurPerUsd: null })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('config.ts', () => {
  test('a model with a cache write meter has a cache write price', () => {
    for (const model of models.filter((m) => m.AzurePriceTags?.cacheWrite)) expect(model.price.cacheWrite, model.name).toBeDefined()
  })
})
