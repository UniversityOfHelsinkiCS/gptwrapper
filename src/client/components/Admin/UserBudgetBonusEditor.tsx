import { useState } from 'react'
import { Box, Button, InputAdornment, TextField } from '@mui/material'
import { useTranslation } from 'react-i18next'

import type { User } from '../../types'
import { useBudgetBonusInput } from '../../hooks/useBudgetBonusInput'
import useUserBudgetBonusMutation from '../../hooks/useUserBudgetBonusMutation'
import { enqueueSnackbar } from '../common/Snackbar'

/** Admin boost to one user's weekly budget, in percent of the base budget. An empty field removes it. */
export const UserBudgetBonusEditor = ({ user }: { user: User }) => {
  const { t } = useTranslation()
  const mutation = useUserBudgetBonusMutation()
  const [saved, setSaved] = useState<number | null>(user.budgetBonusPercent ?? null)
  const { percent, value, parsed, handleChange } = useBudgetBonusInput(saved)
  const name = `${user.firstNames ?? ''} ${user.lastName ?? ''}`.trim() || user.username

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!parsed.success) return
    try {
      const { budgetBonusPercent } = await mutation.mutateAsync({ userId: user.id, budgetBonusPercent: parsed.data })
      setSaved(budgetBonusPercent)
      enqueueSnackbar(budgetBonusPercent === null ? t('admin:userBoostCleared') : t('admin:userBoostSaved', { percent: budgetBonusPercent }), {
        variant: 'success',
      })
    } catch (err: any) {
      enqueueSnackbar(err.message || t('error:unexpected'), { variant: 'error' })
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      <TextField
        size="small"
        label={t('admin:userBoostLabel')}
        value={value}
        onChange={handleChange}
        slotProps={{
          htmlInput: {
            inputMode: 'numeric',
            'aria-label': t('accessibility:itemAction', { action: t('admin:userBoostLabel'), item: name }),
            'data-testid': `user-boost-input-${user.id}`,
          },
          input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
        }}
        sx={{ width: 160 }}
      />
      <Button type="submit" variant="outlined" disabled={!parsed.success || percent === saved || mutation.isPending} data-testid={`user-boost-save-${user.id}`}>
        {t('common:save')}
      </Button>
    </Box>
  )
}
