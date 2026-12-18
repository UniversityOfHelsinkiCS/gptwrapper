import { useEffect, useState } from 'react'
import { Box, TextField, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { DEFAULT_TOKEN_LIMIT } from '@config'
import { MAX_TOKEN_LIMIT, TokenLimitSchema } from '@shared/course'
import type { Course } from '../../../types'
import { useEditCourseMutation } from '../../../hooks/useCourseMutation'
import { enqueueSnackbar } from '../../common/Snackbar'
import { FormError, useFormError } from '../../common/accessibility/FormError'
import { AdminSettingRow, SettingSaveButton, settingDescriptionId, settingTitleId } from './AdminSettingRow'

const ID = 'token-limit'
const STATUS_ID = 'token-limit-status'
const INPUT_ID = 'course-token-limit-input'

const formatLimit = new Intl.NumberFormat('fi').format
const digitsOf = (value: string) => value.replace(/\D/g, '')

const caretAfterDigits = (formatted: string, digitCount: number) => {
  let caret = 0
  for (let seen = 0; seen < digitCount && caret < formatted.length; caret++) {
    if (/\d/.test(formatted[caret])) seen++
  }
  return caret
}

export const CourseTokenLimitEditor = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const mutation = useEditCourseMutation(course.courseId as string)
  const [error, setError] = useFormError()
  const [limit, setLimit] = useState<number | undefined>(course.usageLimit)

  const parsed = TokenLimitSchema.safeParse(limit)
  const invalid = !parsed.success
  const unchanged = limit === course.usageLimit
  const blocked = invalid || unchanged || mutation.isPending

  useEffect(() => setLimit(course.usageLimit), [course.usageLimit])

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const digits = digitsOf(input.value)
    const next = digits ? Number(digits) : undefined
    if (next !== undefined && next > MAX_TOKEN_LIMIT) return

    const digitsBeforeCaret = digitsOf(input.value.slice(0, input.selectionStart ?? input.value.length)).length
    setLimit(next)
    requestAnimationFrame(() => {
      const caret = caretAfterDigits(input.value, digitsBeforeCaret)
      input.setSelectionRange(caret, caret)
    })
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (blocked || !parsed.success) return
    setError(null)
    try {
      await mutation.mutateAsync({ usageLimit: parsed.data })
      enqueueSnackbar(t('course:tokenLimitSaved', { limit: formatLimit(parsed.data) }), { variant: 'success' })
      document.getElementById(INPUT_ID)?.focus()
    } catch (err: any) {
      setError(err.message || t('error:unexpected'))
    }
  }

  return (
    <AdminSettingRow id={ID} title={t('course:tokenLimitTitle')} description={t('course:tokenLimitHelp', { default: formatLimit(DEFAULT_TOKEN_LIMIT) })}>
      <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TextField
            size="small"
            value={limit === undefined ? '' : formatLimit(limit)}
            onChange={handleChange}
            id={INPUT_ID}
            error={invalid}
            slotProps={{
              htmlInput: {
                inputMode: 'numeric',
                'aria-labelledby': settingTitleId(ID),
                'aria-describedby': `${settingDescriptionId(ID)} ${STATUS_ID}`,
                'aria-invalid': invalid,
                'data-testid': 'course-token-limit-input',
              },
            }}
            sx={{ flex: 1 }}
          />
          <SettingSaveButton blocked={blocked} testId="course-token-limit-save" />
        </Box>
        <Typography id={STATUS_ID} variant="caption" component="p" color={invalid ? 'error' : 'text.secondary'} sx={{ mt: 1 }}>
          {invalid ? t('course:tokenLimitInvalid') : t('course:tokenLimitLabel')}
        </Typography>
        <FormError error={error} />
      </Box>
    </AdminSettingRow>
  )
}
