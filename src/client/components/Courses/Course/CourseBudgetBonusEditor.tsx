import { useEffect, useState } from 'react'
import { Box, Chip, InputAdornment, TextField, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { MAX_BUDGET_BONUS_PERCENT } from '@shared/course'
import type { Course } from '../../../types'
import { useBudgetBonusInput } from '../../../hooks/useBudgetBonusInput'
import { useEditCourseMutation } from '../../../hooks/useCourseMutation'
import { enqueueSnackbar } from '../../common/Snackbar'
import { FormError, useFormError } from '../../common/accessibility/FormError'
import { announceToScreenReader, forgetScreenReaderMessage } from '../../common/accessibility/SnackbarAnnouncer'
import { AdminSettingRow, SettingSaveButton, settingDescriptionId, settingTitleId } from './AdminSettingRow'

const ID = 'budget-bonus'
const STATUS_ID = 'budget-bonus-status'
const INPUT_ID = 'course-budget-bonus-input'
const PRESETS = [null, 50, 100, 200, 300].filter((preset) => preset === null || preset <= MAX_BUDGET_BONUS_PERCENT)

export const CourseBudgetBonusEditor = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const mutation = useEditCourseMutation(course.courseId as string)
  const [error, setError] = useFormError()
  const current = course.budgetBonusPercent ?? null
  // An empty field clears the bonus
  const { percent, value, parsed, handleChange, setPercent } = useBudgetBonusInput(current)
  const unchanged = percent === current
  const blocked = !parsed.success || unchanged || mutation.isPending

  useEffect(() => setPercent(current), [current, setPercent])

  const [saveReminder, setSaveReminder] = useState<string | null>(null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (blocked || !parsed.success) return
    setError(null)
    try {
      await mutation.mutateAsync({ budgetBonusPercent: parsed.data })
      // Saved now, so the reminder is not repeated with the message below
      if (saveReminder) forgetScreenReaderMessage(saveReminder)
      enqueueSnackbar(parsed.data === null ? t('course:budgetBonusCleared') : t('course:budgetBonusSaved', { percent: parsed.data }), {
        variant: 'success',
      })
      document.getElementById(settingTitleId(ID))?.focus()
    } catch (err: any) {
      setError(err.message || t('error:unexpected'))
    }
  }

  const presetLabel = (preset: number | null) => (preset === null ? t('course:noBonus') : `+${preset} %`)

  // The preset only fills in the field, so screen reader users are told that it still has to be saved
  const choosePreset = (preset: number | null) => {
    setPercent(preset)
    if (saveReminder) forgetScreenReaderMessage(saveReminder)
    const message =
      preset === current
        ? t('course:budgetBonusPresetSaved', { value: presetLabel(preset) })
        : t('course:budgetBonusPresetChosen', { value: presetLabel(preset) })
    setSaveReminder(message)
    announceToScreenReader(message)
  }

  return (
    <AdminSettingRow id={ID} title={t('course:budgetBonusTitle')} description={t('course:budgetBonusHelp')}>
      <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TextField
            size="small"
            placeholder="0"
            value={value}
            onChange={handleChange}
            id={INPUT_ID}
            slotProps={{
              htmlInput: {
                inputMode: 'numeric',
                'aria-labelledby': settingTitleId(ID),
                'aria-describedby': `${settingDescriptionId(ID)} ${STATUS_ID}`,
                'data-testid': 'course-budget-bonus-input',
              },
              input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
            }}
            sx={{ flex: 1 }}
          />
          <SettingSaveButton blocked={blocked} testId="course-budget-bonus-save" />
        </Box>
        <Box role="group" aria-labelledby={settingTitleId(ID)} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
          {PRESETS.map((preset) => (
            <Chip
              key={preset ?? 'none'}
              label={presetLabel(preset)}
              variant="outlined"
              color={percent === preset ? 'primary' : 'default'}
              aria-pressed={percent === preset}
              onClick={() => choosePreset(preset)}
              sx={{ fontWeight: 600, ...(percent === preset && { bgcolor: 'action.selected' }) }}
            />
          ))}
        </Box>
        <Typography id={STATUS_ID} variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
          {current === null ? t('course:budgetBonusNone') : t('course:budgetBonusCurrent', { percent: current })}{' '}
          {t('course:budgetBonusMax', { max: MAX_BUDGET_BONUS_PERCENT })}
        </Typography>
        <FormError error={error} />
      </Box>
    </AdminSettingRow>
  )
}
