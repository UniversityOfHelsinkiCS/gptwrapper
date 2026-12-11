import { useId, useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, TextField } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { MAX_BUDGET_BONUS_PERCENT } from '@shared/course'
import type { User } from '../../types'
import { useBudgetBonusInput } from '../../hooks/useBudgetBonusInput'
import useUserBudgetBonusMutation from '../../hooks/useUserBudgetBonusMutation'
import { enqueueSnackbar } from '../common/Snackbar'

const userName = (user: User) => `${user.firstNames ?? ''} ${user.lastName ?? ''}`.trim() || user.username

/** The boost form, mounted only while the dialog is open so that it starts from the saved boost every time. */
const BoostForm = ({
  user,
  saved,
  onSaved,
  onClose,
  titleId,
}: {
  user: User
  saved: number | null
  onSaved: (percent: number | null) => void
  onClose: () => void
  titleId: string
}) => {
  const { t } = useTranslation()
  const mutation = useUserBudgetBonusMutation()
  const { percent, value, parsed, handleChange } = useBudgetBonusInput(saved)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!parsed.success) return
    try {
      const { budgetBonusPercent } = await mutation.mutateAsync({ userId: user.id, budgetBonusPercent: parsed.data })
      onSaved(budgetBonusPercent)
      enqueueSnackbar(budgetBonusPercent === null ? t('admin:userBoostCleared') : t('admin:userBoostSaved', { percent: budgetBonusPercent }), {
        variant: 'success',
      })
      onClose()
    } catch (err: any) {
      enqueueSnackbar(err.message || t('error:unexpected'), { variant: 'error' })
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <DialogTitle id={titleId}>{t('admin:userBoostTitle', { name: userName(user) })}</DialogTitle>
      <DialogContent sx={{ pt: 1 }}>
        <TextField
          sx={{ mt: 1 }}
          autoFocus
          fullWidth
          label={t('admin:userBoostLabel', { max: MAX_BUDGET_BONUS_PERCENT })}
          value={value}
          onChange={handleChange}
          slotProps={{
            htmlInput: { inputMode: 'numeric', 'data-testid': `user-boost-input-${user.id}` },
            input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common:cancel')}</Button>
        <Button
          type="submit"
          variant="contained"
          disabled={!parsed.success || percent === saved || mutation.isPending}
          data-testid={`user-boost-save-${user.id}`}
        >
          {t('common:save')}
        </Button>
      </DialogActions>
    </form>
  )
}

/** Admin boost to one user's weekly budget, in percent of the base budget, set in a dialog. An empty field removes it. */
export const UserBudgetBonusEditor = ({ user }: { user: User }) => {
  const { t } = useTranslation()
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<number | null>(user.budgetBonusPercent ?? null)
  const buttonText = saved === null ? t('admin:userBoostButton') : `${t('admin:userBoostButton')} (+${saved} %)`

  return (
    <>
      <Button
        variant="outlined"
        onClick={() => setOpen(true)}
        aria-label={t('accessibility:itemAction', { action: buttonText, item: userName(user) })}
        data-testid={`user-boost-open-${user.id}`}
      >
        {buttonText}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby={titleId} fullWidth maxWidth="xs">
        <BoostForm user={user} saved={saved} onSaved={setSaved} onClose={() => setOpen(false)} titleId={titleId} />
      </Dialog>
    </>
  )
}
