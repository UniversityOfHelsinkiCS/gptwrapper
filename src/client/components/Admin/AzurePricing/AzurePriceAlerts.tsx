import { Alert, Button, Link, Stack } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink } from 'react-router-dom'

import type { AzurePriceAlert } from '@shared/azurePricing'
import { useAcknowledgeAzurePriceAlertMutation } from '../../../hooks/useAzurePricing'
import { formatUsdEur } from './formatPrice'
import { modelLabel } from './modelLabel'

const AzurePriceAlerts = ({ alerts }: { alerts: AzurePriceAlert[] }) => {
  const { t, i18n } = useTranslation()
  const acknowledge = useAcknowledgeAzurePriceAlertMutation()

  if (alerts.length === 0) return null

  return (
    <Stack spacing={1}>
      {alerts.map((alert) => {
        const field = t(`admin:priceField_${alert.priceField}`)
        const model = modelLabel(t, alert)
        return (
          <Alert
            key={alert.id}
            severity="warning"
            role="status"
            action={
              <Button
                color="inherit"
                variant="outlined"
                size="small"
                disabled={acknowledge.isPending}
                onClick={() => acknowledge.mutate(alert.id)}
                aria-label={t('admin:acknowledgePriceAlertOf', { model, field, interpolation: { escapeValue: false } })}
              >
                {t('admin:acknowledgePriceAlert')}
              </Button>
            }
          >
            {t('admin:azurePriceAlert', {
              model,
              field,
              azure: formatUsdEur(alert.azurePrice, alert.eurPerUsd, i18n.language),
              baseline: formatUsdEur(alert.baselinePrice, alert.eurPerUsd, i18n.language),
              interpolation: { escapeValue: false },
            })}{' '}
            <Link component={RouterLink} to="/admin/azure-pricing" color="inherit">
              {t('admin:viewAzurePrices')}
            </Link>
          </Alert>
        )
      })}
    </Stack>
  )
}

export default AzurePriceAlerts
