// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../db/models', () => ({
  AzureModelPrice: { findAll: vi.fn(), findByPk: vi.fn(), create: vi.fn() },
  AzurePriceAlert: { findAll: vi.fn(), findByPk: vi.fn(), create: vi.fn() },
}))
vi.mock('../../util/logger', () => ({ default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }))
vi.mock('./fetchAzurePrices', () => ({ fetchAzurePrices: vi.fn() }))

import { AzureModelPrice, AzurePriceAlert } from '../../db/models'
import type { AzurePrices } from '../../../shared/azurePricing'
import { acknowledgePriceAlert, checkAzurePrices } from './checkAzurePrices'
import { fetchAzurePrices } from './fetchAzurePrices'

const MODEL = 'gpt-5.1'

const price = (value: number, source = 'm') => ({ price: value, source })

const fetched = (prices: AzurePrices, missingMeters: string[] = []) =>
  vi.mocked(fetchAzurePrices).mockResolvedValue({ models: [{ modelName: MODEL, prices, missingMeters }], eurPerUsd: 0.9 })

const savedRow = (baseline: AzurePrices, prices: AzurePrices = baseline) => {
  const row = { modelName: MODEL, prices, baseline, update: vi.fn() }
  vi.mocked(AzureModelPrice.findAll).mockResolvedValue([row] as any)
  vi.mocked(AzureModelPrice.findByPk).mockResolvedValue(row as any)
  return row
}

const openAlert = (azurePrice: number, priceField = 'output') => ({ modelName: MODEL, priceField, azurePrice, update: vi.fn() })

describe('checkAzurePrices', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(AzureModelPrice.findAll).mockResolvedValue([])
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([])
  })

  test('takes the prices of a model checked for the first time as its baseline, without alerts', async () => {
    fetched({ input: price(1.2343) })

    await checkAzurePrices()

    expect(AzureModelPrice.create).toHaveBeenCalledWith(
      expect.objectContaining({ modelName: MODEL, prices: { input: price(1.2343) }, baseline: { input: price(1.2343) }, eurPerUsd: 0.9 }),
    )
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test('saves the new prices but keeps the baseline', async () => {
    const row = savedRow({ input: price(1.2343) })
    fetched({ input: price(1.2343) }, ['missing meter'])

    await checkAzurePrices()

    expect(row.update).toHaveBeenCalledWith(expect.objectContaining({ prices: { input: price(1.2343) }, missingMeters: ['missing meter'], eurPerUsd: 0.9 }))
    expect(row.update.mock.calls[0][0].baseline).toEqual({ input: price(1.2343) })
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test.each([
    ['rises', 1.5],
    ['falls', 1.1],
  ])('opens an alert when the price %s from the baseline', async (_change, newPrice) => {
    savedRow({ input: price(1.2343) })
    fetched({ input: price(newPrice) })

    await checkAzurePrices()

    expect(AzurePriceAlert.create).toHaveBeenCalledWith(
      expect.objectContaining({ modelName: MODEL, priceField: 'input', baselinePrice: 1.2343, azurePrice: newPrice }),
    )
  })

  test('takes a price the baseline has none for as its baseline, without an alert', async () => {
    const row = savedRow({})
    fetched({ input: price(1.2343), cacheWrite: price(1.5) })

    await checkAzurePrices()

    expect(row.update.mock.calls[0][0].baseline).toEqual({ input: price(1.2343), cacheWrite: price(1.5) })
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test('reports a price that is no longer found and keeps the last EUR rate when the page has none', async () => {
    const row = Object.assign(savedRow({ input: price(1.2343, 'Sol DZ'), cachedInput: price(0.12, 'Sol DZ') }), { eurPerUsd: 0.91 })
    vi.mocked(fetchAzurePrices).mockResolvedValue({
      models: [{ modelName: MODEL, prices: { input: price(1.2343, 'Sol DZ') }, missingMeters: [] }],
      eurPerUsd: null,
    })

    await checkAzurePrices()

    expect(row.update).toHaveBeenCalledWith(expect.objectContaining({ missingMeters: ['Sol DZ: cachedInput'], eurPerUsd: 0.91 }))
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test('opens no second alert while one is open for the same price', async () => {
    savedRow({ output: price(9.8748) })
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([openAlert(11.5)] as any)
    fetched({ output: price(11.5) })

    await checkAzurePrices()

    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test('closes an open alert for an earlier price and opens one for the new price', async () => {
    savedRow({ output: price(9.8748) })
    const earlier = openAlert(10.5)
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([earlier] as any)
    fetched({ output: price(11.5) })

    await checkAzurePrices()

    expect(earlier.update).toHaveBeenCalledWith({ acknowledgedAt: expect.any(Date) })
    expect(AzurePriceAlert.create).toHaveBeenCalledWith(expect.objectContaining({ azurePrice: 11.5 }))
  })

  test('closes open alerts without an admin when the price is back at the baseline', async () => {
    savedRow({ output: price(9.8748) })
    const alert = openAlert(11.5)
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([alert] as any)
    fetched({ output: price(9.8748) })

    await checkAzurePrices()

    expect(alert.update).toHaveBeenCalledWith({ acknowledgedAt: expect.any(Date) })
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test('leaves the alerts of a missing meter alone', async () => {
    savedRow({ output: price(9.8748) })
    const alert = openAlert(11.5)
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([alert] as any)
    fetched({}, ['GPT 5.1 opt Dz 1M Tokens'])

    await checkAzurePrices()

    expect(alert.update).not.toHaveBeenCalled()
    expect(AzurePriceAlert.create).not.toHaveBeenCalled()
  })

  test("leaves another field's open alert alone", async () => {
    savedRow({ input: price(1.2343), output: price(9.8748) })
    const alert = openAlert(11.5)
    vi.mocked(AzurePriceAlert.findAll).mockResolvedValue([alert] as any)
    fetched({ input: price(1.2343) })

    await checkAzurePrices()

    expect(alert.update).not.toHaveBeenCalled()
  })
})

describe('acknowledgePriceAlert', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const alert = (overrides: Record<string, unknown> = {}) => ({
    modelName: MODEL,
    priceField: 'output',
    azurePrice: 11.5,
    acknowledgedAt: null,
    update: vi.fn(),
    ...overrides,
  })

  test('makes the new price the baseline and records the admin', async () => {
    const row = savedRow({ input: price(1.2343), output: price(9.8748) }, { input: price(1.2343), output: price(11.5) })
    const a = alert()

    vi.mocked(AzurePriceAlert.findByPk).mockResolvedValue(a as any)

    await acknowledgePriceAlert('alert-1', 'admin-1')

    expect(row.update).toHaveBeenCalledWith({ baseline: { input: price(1.2343), output: price(11.5) } })
    expect(a.update).toHaveBeenCalledWith({ acknowledgedBy: 'admin-1', acknowledgedAt: expect.any(Date) })
  })

  test('closes an alert whose price is no longer current without moving the baseline', async () => {
    const row = savedRow({ output: price(9.8748) }, { output: price(12) })
    const a = alert()

    vi.mocked(AzurePriceAlert.findByPk).mockResolvedValue(a as any)

    await acknowledgePriceAlert('alert-1', 'admin-1')

    expect(row.update).not.toHaveBeenCalled()
    expect(a.update).toHaveBeenCalledWith({ acknowledgedBy: 'admin-1', acknowledgedAt: expect.any(Date) })
  })

  test('throws not found for an unknown alert', async () => {
    vi.mocked(AzurePriceAlert.findByPk).mockResolvedValue(null)

    await expect(acknowledgePriceAlert('missing', 'admin-1')).rejects.toMatchObject({ status: 404 })
  })

  test('does nothing for an alert that is already closed', async () => {
    const row = savedRow({ output: price(9.8748) })
    const a = alert({ acknowledgedAt: new Date() })

    vi.mocked(AzurePriceAlert.findByPk).mockResolvedValue(a as any)

    await acknowledgePriceAlert('alert-1', 'admin-1')

    expect(row.update).not.toHaveBeenCalled()
    expect(a.update).not.toHaveBeenCalled()
  })
})
