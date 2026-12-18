import { useMemo, useState } from 'react'
import { Typography, Box, ClickAwayListener, useTheme, ToggleButton, ToggleButtonGroup, Table, TableHead, TableBody, TableRow, TableCell } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { PromptUsageData } from '../../../hooks/useCourse'
import type { ActivityPeriod } from '../../../types'
import { chartAxisColor, chartSeriesColor, chartTooltipStyle } from '../../../util/charts'
import CourseCard from '../../ChatV2/CourseView/CourseCard'
import { selectedTabStyle } from '../../../util/accessibility'
import { ScrollableRegion } from '../../common/accessibility/ScrollableRegion'

const formatDateLabel = (dateStr: string): string => {
  const date = new Date(dateStr)
  return `${date.getDate()}.${date.getMonth() + 1}.`
}

type Props = {
  promptUsages: PromptUsageData[]
  activityPeriod: ActivityPeriod
}

const PromptUsageHistogram = ({ promptUsages, activityPeriod }: Props) => {
  const { t, i18n } = useTranslation()
  const theme = useTheme()
  const [showTable, setShowTable] = useState(false)
  // The day whose details are shown. Recharts opens them on click but never closes them, so that is done here.
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  const toggleTooltip = (state: { activeTooltipIndex?: number } | null) => {
    const index = state?.activeTooltipIndex ?? null
    setOpenIndex((current) => (index === current ? null : index))
  }

  const { chartData, promptNames, promptTotals } = useMemo(() => {
    const promptTotals = new Map<string, number>()
    const promptMap = new Map<string, string>()
    for (const pu of promptUsages) {
      const key = pu.promptId ?? '_custom'
      if (!promptMap.has(key)) {
        promptMap.set(key, pu.promptName ?? t('course:customPrompt'))
      }
      promptTotals.set(key, (promptTotals.get(key) ?? 0) + pu.totalTokens)
    }

    const promptNames = Array.from(promptMap.entries())
      .map(([key, name]) => ({ key, name }))
      .sort((a, b) => (promptTotals.get(b.key) ?? 0) - (promptTotals.get(a.key) ?? 0))

    const dates = [...new Set(promptUsages.map((pu) => pu.date))].sort()

    const usageByDateAndPrompt = new Map<string, Map<string, number>>()
    for (const pu of promptUsages) {
      const key = pu.promptId ?? '_custom'
      if (!usageByDateAndPrompt.has(pu.date)) {
        usageByDateAndPrompt.set(pu.date, new Map())
      }
      usageByDateAndPrompt.get(pu.date)!.set(key, pu.totalTokens)
    }

    const chartData = dates.map((date) => {
      const row: Record<string, string | number> = { date: formatDateLabel(date) }
      const dayData = usageByDateAndPrompt.get(date)
      for (const { key } of promptNames) {
        row[key] = dayData?.get(key) ?? 0
      }
      return row
    })

    return { chartData, promptNames, promptTotals }
  }, [promptUsages, activityPeriod, t])

  if (!promptUsages || promptUsages.length === 0) {
    return (
      <CourseCard title={t('course:promptUsageTitle')}>
        <Typography color="text.secondary">{t('course:noData')}</Typography>
      </CourseCard>
    )
  }

  const formatTick = (value: number) => value.toLocaleString(i18n.language)

  const maxDayTotal = Math.max(...chartData.map((row) => promptNames.reduce((sum, { key }) => sum + Number(row[key]), 0)))
  const yAxisWidth = Math.max(40, formatTick(maxDayTotal).length * 7 + 16)

  const grandTotal = promptNames.reduce((sum, { key }) => sum + (promptTotals.get(key) ?? 0), 0)

  return (
    <CourseCard
      title={t('course:promptUsageTitle')}
      titleId="prompt-usage-title"
      action={
        <ToggleButtonGroup
          exclusive
          size="small"
          value={showTable ? 'table' : 'chart'}
          onChange={(_, view: 'chart' | 'table' | null) => {
            if (!view) return
            setShowTable(view === 'table')
            setOpenIndex(null)
          }}
          aria-labelledby="prompt-usage-title"
          sx={{
            '& .MuiToggleButton-root': { textTransform: 'none', color: 'text.primary', px: 1.5, py: 0.5 },
            // Selection shown by background and weight, as for tabs, not by colour alone
            '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': selectedTabStyle,
          }}
        >
          <ToggleButton value="chart">{t('course:showChart')}</ToggleButton>
          <ToggleButton value="table">{t('course:showTable')}</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      {showTable ? (
        <ScrollableRegion label={t('accessibility:scrollableTable')}>
          <Table size="small" aria-label={t('course:promptUsageTitle')}>
            <TableHead sx={{ backgroundColor: 'background.subtle' }}>
              <TableRow>
                <TableCell>
                  <strong>{t('course:date')}</strong>
                </TableCell>
                {promptNames.map(({ key, name }) => (
                  <TableCell key={key} align="right">
                    <strong>{name}</strong>
                  </TableCell>
                ))}
                <TableCell align="right">
                  <strong>{t('course:total')}</strong>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {chartData.map((row) => (
                <TableRow key={row.date}>
                  <TableCell component="th" scope="row">
                    {row.date}
                  </TableCell>
                  {promptNames.map(({ key }) => (
                    <TableCell key={key} align="right">
                      {Number(row[key]).toLocaleString()}
                    </TableCell>
                  ))}
                  <TableCell align="right">{promptNames.reduce((sum, { key }) => sum + Number(row[key]), 0).toLocaleString()}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell component="th" scope="row">
                  <strong>{t('course:total')}</strong>
                </TableCell>
                {promptNames.map(({ key }) => (
                  <TableCell key={key} align="right">
                    <strong>{(promptTotals.get(key) ?? 0).toLocaleString()}</strong>
                  </TableCell>
                ))}
                <TableCell align="right">
                  <strong>{grandTotal.toLocaleString()}</strong>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </ScrollableRegion>
      ) : (
        <>
          <ClickAwayListener onClickAway={() => setOpenIndex(null)}>
            <Box role="img" aria-label={t('course:promptUsageChartLabel')} sx={{ minWidth: 0 }}>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={chartData} onClick={toggleTooltip}>
                  <CartesianGrid vertical={false} stroke={theme.palette.divider} />
                  <XAxis dataKey="date" stroke={chartAxisColor(theme)} tick={{ fontSize: 12 }} />
                  <YAxis stroke={chartAxisColor(theme)} tick={{ fontSize: 12 }} tickFormatter={formatTick} width={yAxisWidth} />
                  <Tooltip
                    trigger="click"
                    active={openIndex === null ? false : undefined}
                    {...chartTooltipStyle(theme)}
                    cursor={{ fill: theme.palette.action.hover }}
                    formatter={(value: number) => value.toLocaleString()}
                  />
                  {promptNames.map(({ key, name }, idx) => (
                    <Bar key={key} dataKey={key} name={name} stackId="tokens" fill={chartSeriesColor(theme, idx)} stroke={theme.palette.background.paper} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </ClickAwayListener>

          <Box component="ul" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, columnGap: 2, listStyle: 'none', p: 0, m: 0, mt: 1 }}>
            {promptNames.map(({ key, name }, idx) => (
              <Box component="li" key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                <Box sx={{ width: 12, height: 12, borderRadius: '3px', flexShrink: 0, bgcolor: chartSeriesColor(theme, idx) }} />
                <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>
                  {name}
                </Typography>
              </Box>
            ))}
          </Box>
        </>
      )}
    </CourseCard>
  )
}

export default PromptUsageHistogram
