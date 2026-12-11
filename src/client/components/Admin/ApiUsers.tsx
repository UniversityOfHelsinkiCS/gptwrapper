import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'

import useApiUsers from '../../hooks/useApiUsers'
import useResetUsageMutation from '../../hooks/useResetUsageMutation'
import { useTokensEnforced } from '../../hooks/useUsageEnforcement'
import { enqueueSnackbar } from '../common/Snackbar'
import ApiKeyCount from './ApiKeyCount'

const ApiUsers = () => {
  const { t, i18n } = useTranslation()

  const { data: apiUsers, isLoading, error, refetch } = useApiUsers()
  const resetUsage = useResetUsageMutation()
  const tokensEnforced = useTokensEnforced()

  const onResetUsage = (userId: string) =>
    resetUsage.mutate(userId, {
      onSuccess: () => {
        enqueueSnackbar(t('admin:generalUsageResetDone'), { variant: 'success' })
        refetch()
      },
      onError: (err: Error) => enqueueSnackbar(err.message, { variant: 'error' }),
    })

  if (isLoading) return null

  if (error || !apiUsers) {
    return (
      <Box my={2}>
        <Typography>{t('error:unexpected')}</Typography>
      </Box>
    )
  }

  const sortedApiUsers = [...apiUsers].sort((a, b) =>
    tokensEnforced ? b.usage - a.usage || b.apiKeyNames.length - a.apiKeyNames.length : b.cost - a.cost || b.apiKeyNames.length - a.apiKeyNames.length,
  )

  const euros = (amount: number) => new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(amount)
  const percent = (cost: number, limit: number) => `${Math.round(limit > 0 ? (cost / limit) * 100 : 0)} %`

  return (
    <Box my={2}>
      <Typography variant="h4" component="h3" sx={{ mb: 2 }}>
        {t('admin:apiUsers')}
      </Typography>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{t('admin:participantName')}</TableCell>
              <TableCell>{t('admin:username')}</TableCell>
              <TableCell>{t('admin:studentNumber')}</TableCell>
              <TableCell align="right">{t('apiKeys:title')}</TableCell>
              {tokensEnforced ? (
                <TableCell align="right">{t('admin:generalUsage')}</TableCell>
              ) : (
                <>
                  <TableCell align="right">{t('admin:weeklyCost')}</TableCell>
                  <TableCell align="right">{t('admin:costPercent')}</TableCell>
                  <TableCell>{t('admin:budgetComposition')}</TableCell>
                </>
              )}
              {tokensEnforced && <TableCell>{t('admin:actions')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {sortedApiUsers.map((apiUser) => (
              <TableRow key={apiUser.id}>
                <TableCell component="th" scope="row">
                  {apiUser.lastName} {apiUser.firstNames}
                </TableCell>
                <TableCell>{apiUser.username}</TableCell>
                <TableCell>{apiUser.studentNumber}</TableCell>
                <TableCell align="right">
                  <ApiKeyCount names={apiUser.apiKeyNames} />
                </TableCell>
                {tokensEnforced ? (
                  <TableCell align="right">{apiUser.usage}</TableCell>
                ) : (
                  <>
                    <TableCell align="right">
                      {euros(apiUser.cost)} / {euros(apiUser.budget.limit)}
                    </TableCell>
                    <TableCell align="right">{percent(apiUser.cost, apiUser.budget.limit)}</TableCell>
                    <TableCell>
                      <Typography variant="body2" component="span" sx={{ display: 'block' }}>
                        {t('admin:budgetBase', { amount: euros(apiUser.budget.base) })}
                      </Typography>
                      {apiUser.budget.bonuses.map((bonus) => (
                        <Typography key={bonus.courseId} variant="body2" component="span" sx={{ display: 'block' }}>
                          {t('admin:budgetBonus', { percent: bonus.percent, course: bonus.name[i18n.language] || bonus.name.en || bonus.courseId })}
                        </Typography>
                      ))}
                      {apiUser.budget.userBonusPercent != null && (
                        <Typography variant="body2" component="span" sx={{ display: 'block' }}>
                          {t('admin:budgetUserBonus', { percent: apiUser.budget.userBonusPercent })}
                        </Typography>
                      )}
                    </TableCell>
                  </>
                )}
                {tokensEnforced && (
                  <TableCell>
                    <Button size="small" variant="outlined" disabled={apiUser.usage === 0} onClick={() => onResetUsage(apiUser.id)}>
                      {t('admin:resetTokens')}
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

export default ApiUsers
