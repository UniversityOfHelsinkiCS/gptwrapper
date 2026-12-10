import { Op } from 'sequelize'

import { type ModelConfig, models, ModelProvider } from '@config'
import { AzureModelPrice, AzurePriceAlert } from '../../db/models'
import type { AzureModelPrice as AzureModelPriceResponse, AzurePriceAlert as AzurePriceAlertResponse, AzurePricesResponse } from '../../../shared/azurePricing'
import { LONG_CONTEXT_SUFFIX, parseUsageKey, TOKEN_TYPES } from '../../../shared/usage'

// The check runs daily, so an older check means at least one scheduled run failed.
const STALE_AFTER_MS = 36 * 60 * 60 * 1000

const modelDisplayName = (modelName: string) => models.find((model) => model.name === modelName)?.displayName ?? modelName

const modelPriceEntry = (model: ModelConfig, row: AzureModelPrice | undefined, longContext: boolean): AzureModelPriceResponse => {
  const fromPage = longContext || model.AzurePricePageRow
  return {
    modelName: longContext ? `${model.name}${LONG_CONTEXT_SUFFIX}` : model.name,
    displayName: model.displayName,
    longContext,
    enabled: model.enabled,
    meteredFields: TOKEN_TYPES.filter((field) => (fromPage ? row?.prices[field] || row?.baseline[field] : model.AzurePriceTags?.[field])),
    azurePrice: row?.prices ?? null,
    baseline: row?.baseline ?? null,
    missingMeters: row?.missingMeters ?? [],
  }
}

export const getAzurePrices = async (): Promise<AzurePricesResponse> => {
  const rows = await AzureModelPrice.findAll()
  const rowsByModel = new Map(rows.map((row) => [row.modelName, row]))
  const latest = rows.reduce<AzureModelPrice | undefined>((newest, row) => (!newest || row.fetchedAt > newest.fetchedAt ? row : newest), undefined)

  return {
    fetchedAt: latest?.fetchedAt.toISOString() ?? null,
    stale: latest !== undefined && Date.now() - latest.fetchedAt.getTime() > STALE_AFTER_MS,
    eurPerUsd: latest?.eurPerUsd ?? null,
    models: models
      .filter((model) => model.provider === ModelProvider.Azure)
      .flatMap((model) => [
        modelPriceEntry(model, rowsByModel.get(model.name), false),
        ...(model.AzurePricePageLongContextRow ? [modelPriceEntry(model, rowsByModel.get(`${model.name}${LONG_CONTEXT_SUFFIX}`), true)] : []),
      ]),
  }
}

export const getOpenPriceAlerts = async (): Promise<AzurePriceAlertResponse[]> => {
  const [alerts, latest] = await Promise.all([
    AzurePriceAlert.findAll({ where: { acknowledgedAt: { [Op.is]: null } }, order: [['detectedAt', 'DESC']] }),
    AzureModelPrice.findOne({ attributes: ['eurPerUsd'], order: [['fetchedAt', 'DESC']] }),
  ])
  const eurPerUsd = latest?.eurPerUsd ?? null

  return alerts.map((alert) => {
    const { model, longContext } = parseUsageKey(alert.modelName)
    return {
      id: alert.id,
      displayName: modelDisplayName(model),
      longContext,
      priceField: alert.priceField,
      baselinePrice: alert.baselinePrice,
      azurePrice: alert.azurePrice,
      eurPerUsd,
    }
  })
}
