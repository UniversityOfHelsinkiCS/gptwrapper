import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Paper,
  Switch,
  Table,
  TableBody,
  TableCell,
  type TableCellProps,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { isPriceChanged, priceChanges, type AzureModelPrice, type PriceField } from '@shared/azurePricing'
import { TOKEN_TYPES } from '@shared/usage'
import { useAzurePrices, useRefreshAzurePricesMutation } from '../../../hooks/useAzurePricing'
import { ScrollableRegion } from '../../common/accessibility/ScrollableRegion'
import { formatPrice } from './formatPrice'
import { modelLabel } from './modelLabel'

const numberSx = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const

const changedSx = { ...numberSx, color: 'error.main', fontWeight: 'bold' } as const

const groupStartSx = { borderLeft: '1px solid', borderLeftColor: 'divider' } as const

type EurPerUsd = number | null

const HeaderCell = (props: TableCellProps) => <TableCell component="th" scope="col" {...props} />

const NoPrice = () => {
  const { t } = useTranslation()
  return (
    <>
      <span aria-hidden>–</span>
      <Box component="span" sx={visuallyHidden}>
        {t('admin:noPrice')}
      </Box>
    </>
  )
}

const Eur = ({ usd, eurPerUsd }: { usd: number; eurPerUsd: EurPerUsd }) => {
  const { i18n } = useTranslation()
  if (eurPerUsd === null) return null
  return (
    <Box component="span" sx={{ display: 'block', typography: 'body2', fontWeight: 'normal', color: 'text.secondary' }}>
      {formatPrice(usd * eurPerUsd, i18n.language, { currency: 'EUR', decimals: 2 })}
    </Box>
  )
}

const PriceCell = ({ usd, eurPerUsd, changed = false, sx }: { usd?: number; eurPerUsd: EurPerUsd; changed?: boolean; sx?: TableCellProps['sx'] }) => {
  const { t, i18n } = useTranslation()

  if (usd === undefined)
    return (
      <TableCell align="right" sx={{ ...numberSx, ...sx }}>
        <NoPrice />
      </TableCell>
    )

  return (
    <TableCell align="right" sx={{ ...(changed ? changedSx : numberSx), ...sx }}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
        {changed && <ReportProblemOutlinedIcon fontSize="small" aria-hidden />}
        {formatPrice(usd, i18n.language)}
        {changed && (
          <Box component="span" sx={visuallyHidden}>
            {t('admin:priceChanged')}
          </Box>
        )}
      </Box>
      <Eur usd={usd} eurPerUsd={eurPerUsd} />
    </TableCell>
  )
}

const ModelCell = ({ model }: { model: AzureModelPrice }) => {
  const { t } = useTranslation()
  return (
    <TableCell component="th" scope="row">
      <Typography component="span" sx={{ display: 'block' }}>
        {modelLabel(t, model)}
      </Typography>
      <Typography variant="body2" component="span" color="text.secondary">
        {model.modelName}
      </Typography>
    </TableCell>
  )
}

const AzureCell = ({ model, field, eurPerUsd }: { model: AzureModelPrice; field: PriceField; eurPerUsd: EurPerUsd }) => {
  const { t } = useTranslation()

  const azure = model.azurePrice?.[field]
  if (azure) return <PriceCell usd={azure.price} eurPerUsd={eurPerUsd} changed={isPriceChanged(azure, model.baseline, field)} />

  return (
    <TableCell align="right" sx={{ color: 'text.secondary' }}>
      {model.meteredFields.includes(field) && model.azurePrice ? t('admin:priceNotInList') : <NoPrice />}
    </TableCell>
  )
}

const ChangedPrices = ({ models, eurPerUsd }: { models: AzureModelPrice[]; eurPerUsd: EurPerUsd }) => {
  const { t, i18n } = useTranslation()

  const changes = models.flatMap((model) => priceChanges(model.azurePrice, model.baseline).map((change) => ({ model, ...change })))

  if (changes.length === 0) return <Typography sx={{ mb: 2 }}>{t('admin:noPriceChanges')}</Typography>

  return (
    <Paper sx={{ mb: 2 }}>
      <ScrollableRegion label={t('admin:changedPrices')}>
        <Table size="small" aria-label={t('admin:changedPrices')}>
          <TableHead>
            <TableRow>
              <HeaderCell>{t('admin:model')}</HeaderCell>
              <HeaderCell>{t('admin:priceType')}</HeaderCell>
              <HeaderCell align="right">{t('admin:baselinePrice')}</HeaderCell>
              <HeaderCell align="right">{t('admin:azurePrice')}</HeaderCell>
              <HeaderCell align="right">{t('admin:priceChange')}</HeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {changes.map(({ model, field, azure, baselinePrice }) => (
              <TableRow key={`${model.modelName}-${field}`} hover>
                <ModelCell model={model} />
                <TableCell>
                  <Typography component="span" sx={{ display: 'block' }}>
                    {t(`admin:priceField_${field}`)}
                  </Typography>
                  <Typography variant="body2" component="span" color="text.secondary">
                    {azure.source}
                  </Typography>
                </TableCell>
                <PriceCell usd={baselinePrice} eurPerUsd={eurPerUsd} />
                <PriceCell usd={azure.price} eurPerUsd={eurPerUsd} changed />
                <TableCell align="right" sx={changedSx}>
                  {formatPrice(azure.price - baselinePrice, i18n.language, { signDisplay: 'always' })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollableRegion>
    </Paper>
  )
}

const ModelPriceRow = ({ model, eurPerUsd }: { model: AzureModelPrice; eurPerUsd: EurPerUsd }) => {
  const { t } = useTranslation()

  return (
    <TableRow hover>
      <ModelCell model={model} />
      <TableCell>{model.enabled ? t('common:yes') : t('common:no')}</TableCell>
      {TOKEN_TYPES.flatMap((field) => [
        <PriceCell key={`${field}-baseline`} usd={model.baseline?.[field]?.price} eurPerUsd={eurPerUsd} sx={groupStartSx} />,
        <AzureCell key={`${field}-azure`} model={model} field={field} eurPerUsd={eurPerUsd} />,
      ])}
    </TableRow>
  )
}

const MissingMeters = ({ models }: { models: AzureModelPrice[] }) => {
  const { t } = useTranslation()

  const missing = models.filter((model) => model.missingMeters.length > 0)
  if (missing.length === 0) return null

  const meters = missing.map((model) => `${modelLabel(t, model)}: ${model.missingMeters.join(', ')}`).join('; ')
  return (
    <Alert severity="warning" role="status" sx={{ mb: 2 }}>
      {t('admin:azureMissingMeters', { meters, interpolation: { escapeValue: false } })}
    </Alert>
  )
}

const AllPrices = ({ models, eurPerUsd }: { models: AzureModelPrice[]; eurPerUsd: EurPerUsd }) => {
  const { t } = useTranslation()

  return (
    <Paper sx={{ mt: 1 }}>
      <ScrollableRegion label={t('admin:azurePrices')}>
        <Table size="small" aria-label={t('admin:azurePrices')}>
          <colgroup span={2} />
          {TOKEN_TYPES.map((field) => (
            <colgroup key={field} span={2} />
          ))}
          <TableHead>
            <TableRow>
              <HeaderCell rowSpan={2}>{t('admin:model')}</HeaderCell>
              <HeaderCell rowSpan={2}>{t('admin:modelEnabled')}</HeaderCell>
              {TOKEN_TYPES.map((field) => (
                <HeaderCell key={field} colSpan={2} align="center" scope="colgroup">
                  {t(`admin:priceField_${field}`)}
                </HeaderCell>
              ))}
            </TableRow>
            <TableRow>
              {TOKEN_TYPES.flatMap((field) => [
                <HeaderCell key={`${field}-baseline`} align="right" sx={groupStartSx}>
                  {t('admin:baselinePrice')}
                </HeaderCell>,
                <HeaderCell key={`${field}-azure`} align="right">
                  {t('admin:azurePrice')}
                </HeaderCell>,
              ])}
            </TableRow>
          </TableHead>
          <TableBody>
            {models.map((model) => (
              <ModelPriceRow key={model.modelName} model={model} eurPerUsd={eurPerUsd} />
            ))}
          </TableBody>
        </Table>
      </ScrollableRegion>
    </Paper>
  )
}

const AzurePricing = () => {
  const { t, i18n } = useTranslation()
  const { data, isLoading, isError } = useAzurePrices()
  const refresh = useRefreshAzurePricesMutation()
  const [showAll, setShowAll] = useState(false)

  if (isLoading)
    return (
      <Box my={2}>
        <CircularProgress aria-label={t('admin:azurePrices')} />
      </Box>
    )
  if (isError)
    return (
      <Typography color="error" role="alert" my={2}>
        {t('admin:azurePricesLoadFailed')}
      </Typography>
    )
  if (!data) return null

  const { fetchedAt, eurPerUsd } = data

  return (
    <Box my={2}>
      <Typography variant="h5" component="h3" sx={{ mb: 1 }}>
        {t('admin:azurePrices')}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2 }}>
        <Typography>
          {t('admin:azurePricesInfo')} {t('admin:azurePricesSchedule')}{' '}
          {fetchedAt
            ? t('admin:azurePricesCheckedAt', { time: new Date(fetchedAt).toLocaleString(i18n.language), interpolation: { escapeValue: false } })
            : t('admin:azurePricesNeverChecked')}
        </Typography>
        <Button
          variant="contained"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending}
          aria-busy={refresh.isPending}
          startIcon={refresh.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {t('admin:refreshAzurePrices')}
        </Button>
      </Box>
      {refresh.isError && (
        <Typography color="error" role="alert" sx={{ mb: 2 }}>
          {t('admin:refreshAzurePricesFailed')}
        </Typography>
      )}
      {data.stale && (
        <Alert severity="warning" role="status" sx={{ mb: 2 }}>
          {t('admin:azurePricesStale')}
        </Alert>
      )}
      <MissingMeters models={data.models} />
      {fetchedAt && (
        <>
          <Typography variant="h6" component="h4" sx={{ mb: 1 }}>
            {t('admin:changedPrices')}
          </Typography>
          <ChangedPrices models={data.models} eurPerUsd={eurPerUsd} />
        </>
      )}
      <FormControlLabel control={<Switch checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />} label={t('admin:showAllPrices')} />
      {showAll && <AllPrices models={data.models} eurPerUsd={eurPerUsd} />}
    </Box>
  )
}

export default AzurePricing
