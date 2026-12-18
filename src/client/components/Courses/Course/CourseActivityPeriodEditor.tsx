import { useState, useEffect, useRef } from 'react'
import { Box, Typography, Divider, Stack } from '@mui/material'
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined'
import { DatePicker } from '@mui/x-date-pickers/DatePicker'
import { useTranslation } from 'react-i18next'
import { differenceInCalendarDays, format, isValid } from 'date-fns'
import { enqueueSnackbar } from '../../common/Snackbar'
import { FormError, focusFirstInvalidField, useFormError } from '../../common/accessibility/FormError'
import { announceToScreenReader } from '../../common/accessibility/SnackbarAnnouncer'
import { Course } from '../../../types'
import { useEditCourseMutation } from '../../../hooks/useCourseMutation'
import CourseCard from '../../ChatV2/CourseView/CourseCard'
import { BlueButton, OutlineButtonBlack } from '../../ChatV2/general/Buttons'

export const CourseActivityPeriodEditor = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const mutation = useEditCourseMutation(course.courseId as string)
  const [error, setError] = useFormError()
  const datesRef = useRef<HTMLDivElement>(null)

  const [startDate, setStartDate] = useState(new Date(course.activityPeriod?.startDate || new Date()))
  const [endDate, setEndDate] = useState(new Date(course.activityPeriod?.endDate || new Date()))

  const hasUnsavedChanges =
    format(startDate, 'yyyy-MM-dd') !== format(new Date(course.activityPeriod?.startDate || new Date()), 'yyyy-MM-dd') ||
    format(endDate, 'yyyy-MM-dd') !== format(new Date(course.activityPeriod?.endDate || new Date()), 'yyyy-MM-dd')

  useEffect(() => {
    setStartDate(new Date(course.activityPeriod?.startDate || new Date()))
    setEndDate(new Date(course.activityPeriod?.endDate || new Date()))
  }, [course.courseId])

  const periodInvalid = startDate > endDate

  const handleSubmit = async () => {
    setError(null)
    if (periodInvalid) {
      if (focusFirstInvalidField(datesRef.current)) announceToScreenReader(t('accessibility:savingFailedFixFields'), { assertive: true })
      else setError(t('accessibility:savingFailed', { error: t('course:invalidActivityPeriod') }))
      return
    }
    try {
      await mutation.mutateAsync({
        activityPeriod: {
          startDate: format(startDate, 'yyyy-MM-dd'),
          endDate: format(endDate, 'yyyy-MM-dd'),
        },
      })
      enqueueSnackbar(t('course:courseUpdated'), { variant: 'success' })
      const target = document.getElementsByName('course-activity-period-editor')[0] as HTMLElement | null
      if (target) {
        target.focus()
      }
    } catch (err: any) {
      setError(err.message || t('error:unexpected'))
    }
  }

  const handleCancel = () => {
    setError(null)
    setStartDate(new Date(course.activityPeriod?.startDate || new Date()))
    setEndDate(new Date(course.activityPeriod?.endDate || new Date()))
    const target = document.getElementsByName('course-activity-period-editor')[0] as HTMLElement | null
    if (target) {
      target.focus()
    }
  }

  const weeks = Math.max(1, Math.round(differenceInCalendarDays(endDate, startDate) / 7))

  return (
    <CourseCard icon={<CalendarTodayOutlinedIcon color="primary" aria-hidden />} title={t('course:runningTime')} description={t('course:runningTimeInfo')}>
      <Stack ref={datesRef} direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Box sx={{ flex: 1 }}>
          <Typography component="label" htmlFor="course-opens-at" variant="body2" fontWeight={600} sx={{ display: 'block', mb: 0.75 }}>
            {t('opensAt')}
          </Typography>
          <DatePicker
            name="course-activity-period-editor"
            enableAccessibleFieldDOMStructure={false}
            value={startDate}
            onChange={(date) => date && isValid(date) && setStartDate(date)}
            slotProps={{ textField: { id: 'course-opens-at', fullWidth: true, size: 'small' } }}
          />
        </Box>
        <Box sx={{ flex: 1 }}>
          <Typography component="label" htmlFor="course-closes-at" variant="body2" fontWeight={600} sx={{ display: 'block', mb: 0.75 }}>
            {t('closesAt')}
          </Typography>
          <DatePicker
            enableAccessibleFieldDOMStructure={false}
            value={endDate}
            onChange={(date) => date && isValid(date) && setEndDate(date)}
            slotProps={{
              textField: {
                id: 'course-closes-at',
                fullWidth: true,
                size: 'small',
                error: periodInvalid,
                helperText: periodInvalid ? t('course:invalidActivityPeriod') : undefined,
              },
            }}
            minDate={startDate}
          />
        </Box>
      </Stack>

      <Divider sx={{ my: 2 }} />

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {!periodInvalid && (
          <Typography variant="body2" color="text.secondary">
            {weeks === 1 ? t('course:durationOneWeek') : t('course:durationWeeks', { weeks })}
          </Typography>
        )}

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, ml: 'auto', maxWidth: '100%', '& > *': { flexGrow: 1 } }}>
          <OutlineButtonBlack onClick={handleCancel} disabled={!hasUnsavedChanges}>
            {t('common:cancel')}
          </OutlineButtonBlack>
          <BlueButton onClick={handleSubmit} disabled={!hasUnsavedChanges}>
            {t('course:saveChanges')}
          </BlueButton>
        </Box>
      </Box>

      <FormError error={error} />
    </CourseCard>
  )
}
