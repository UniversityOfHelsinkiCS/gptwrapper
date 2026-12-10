import { Op } from 'sequelize'

import { models } from '@config'
import { AzureModelPrice, AzurePriceAlert } from '../../db/models'
import { ApplicationError } from '../../util/ApplicationError'
import logger from '../../util/logger'
import { priceChanges, type AzureMeterPrice, type PriceChange } from '../../../shared/azurePricing'
import { TOKEN_TYPES } from '../../../shared/usage'
import { fetchAzurePrices } from './fetchAzurePrices'

export const checkAzurePrices = async (): Promise<void> => {
  const { models: fetched, eurPerUsd } = await fetchAzurePrices(models)
  const now = new Date()

  const [rows, openAlerts] = await Promise.all([AzureModelPrice.findAll(), AzurePriceAlert.findAll({ where: { acknowledgedAt: { [Op.is]: null } } })])
  const rowsByModel = new Map(rows.map((row) => [row.modelName, row]))

  for (const { modelName, prices, missingMeters } of fetched) {
    const row = rowsByModel.get(modelName)
    if (!row) {
      await AzureModelPrice.create({ modelName, prices, baseline: prices, missingMeters, fetchedAt: now, eurPerUsd })
      continue
    }
    // A field without a baseline (new on the page, or a fixed row label) takes its first price as the baseline instead of alerting.
    const baseline = { ...prices, ...row.baseline }
    const vanished = TOKEN_TYPES.filter((field) => row.baseline[field] && !prices[field]).map((field) => `${row.baseline[field]?.source}: ${field}`)
    await row.update({
      prices,
      baseline,
      missingMeters: [...missingMeters, ...vanished.filter((name) => !missingMeters.includes(name))],
      fetchedAt: now,
      eurPerUsd: eurPerUsd ?? row.eurPerUsd,
    })

    const changes = new Map(priceChanges(prices, baseline).map((change) => [change.field, change]))
    for (const priceField of TOKEN_TYPES) {
      const azure = prices[priceField]
      if (!azure) continue

      const fieldAlerts = openAlerts.filter((alert) => alert.modelName === modelName && alert.priceField === priceField)
      await syncFieldAlerts(modelName, azure, changes.get(priceField), fieldAlerts, now)
    }
  }

  logger.info('Azure price check complete', { models: fetched.length })
}

const syncFieldAlerts = async (modelName: string, azure: AzureMeterPrice, change: PriceChange | undefined, fieldAlerts: AzurePriceAlert[], now: Date) => {
  for (const alert of fieldAlerts.filter((alert) => !change || alert.azurePrice !== azure.price)) await alert.update({ acknowledgedAt: now })
  if (!change || fieldAlerts.some((alert) => alert.azurePrice === azure.price)) return

  const { field: priceField, baselinePrice } = change
  logger.warn('Azure price changed', { modelName, priceField, baselinePrice, azurePrice: azure.price, source: azure.source })
  await AzurePriceAlert.create({ modelName, priceField, baselinePrice, azurePrice: azure.price, detectedAt: now })
}

export const acknowledgePriceAlert = async (id: string, userId: string): Promise<void> => {
  const alert = await AzurePriceAlert.findByPk(id)
  if (!alert) throw ApplicationError.NotFound('Price alert not found')
  if (alert.acknowledgedAt) return

  const row = await AzureModelPrice.findByPk(alert.modelName)
  const current = row?.prices[alert.priceField]
  if (row && current?.price === alert.azurePrice) await row.update({ baseline: { ...row.baseline, [alert.priceField]: current } })

  await alert.update({ acknowledgedBy: userId, acknowledgedAt: new Date() })
}
