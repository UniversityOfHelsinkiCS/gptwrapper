import { useMutation } from '@tanstack/react-query'

import type { AzurePriceAlert, AzurePricesResponse } from '@shared/azurePricing'
import apiClient from '../util/apiClient'
import queryClient from '../util/queryClient'
import { useGetQuery } from './apiHooks'

const azurePricesQueryKey = ['admin', 'azure-prices']
const azurePriceAlertsQueryKey = ['admin', 'azure-price-alerts']

export const useAzurePrices = () => useGetQuery<AzurePricesResponse>({ queryKey: azurePricesQueryKey, url: '/admin/azure-prices' })

const NO_ALERTS: AzurePriceAlert[] = []

export const useAzurePriceAlerts = (enabled: boolean) => {
  const { data: alerts = NO_ALERTS } = useGetQuery<AzurePriceAlert[]>({
    queryKey: azurePriceAlertsQueryKey,
    url: '/admin/azure-price-alerts',
    enabled,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  })

  return { alerts }
}

const invalidatePricing = () =>
  Promise.all([queryClient.invalidateQueries({ queryKey: azurePricesQueryKey }), queryClient.invalidateQueries({ queryKey: azurePriceAlertsQueryKey })])

export const useRefreshAzurePricesMutation = () =>
  useMutation({
    mutationFn: async () => {
      await apiClient.post('/admin/azure-prices/refresh')
    },
    onSuccess: invalidatePricing,
  })

export const useAcknowledgeAzurePriceAlertMutation = () =>
  useMutation({
    mutationFn: async (id: string) => {
      await apiClient.post(`/admin/azure-price-alerts/${id}/acknowledge`)
    },
    onSuccess: invalidatePricing,
  })
