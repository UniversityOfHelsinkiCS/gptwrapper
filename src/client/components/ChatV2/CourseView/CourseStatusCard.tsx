import { Box, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import PlayArrowOutlinedIcon from '@mui/icons-material/PlayArrowOutlined'
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew'
import { format } from 'date-fns'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useEditCourseMutation } from '../../../hooks/useCourseMutation'
import type { Course } from '../../../types'
import { enqueueSnackbar } from '../../common/Snackbar'
import { FormError, useFormError } from '../../common/accessibility/FormError'
import { GreenButton, RED } from '../general/Buttons'
import { cardSx } from './CourseCard'

const formatDay = (date: string) => format(new Date(date), 'd.M.yyyy')

const statusTexts = (course: Course, t: TFunction) => {
  if (course.status === 'EXPIRED') {
    return { status: t('course:statusEnded'), description: t('course:statusEndedInfo', { date: formatDay(course.activityPeriod.endDate) }) }
  }
  if (!course.activated) return { status: t('course:statusClosed'), description: t('course:curreNotOpen') }
  return {
    status: t('course:statusActive'),
    description:
      course.status === 'NOT_STARTED'
        ? t('course:statusOpensInfo', { date: formatDay(course.activityPeriod.startDate) })
        : t('course:statusActiveInfo', { date: formatDay(course.activityPeriod.endDate) }),
  }
}

const CourseStatusCard = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const mutation = useEditCourseMutation(course.courseId as string)
  const [error, setError] = useFormError()

  const ended = course.status === 'EXPIRED'
  const { activated } = course
  const tone = activated && !ended ? 'success' : 'error'
  const { status, description } = statusTexts(course, t)

  const toggleActivated = async () => {
    if (mutation.isPending) return
    if (!window.confirm(activated ? t('course:deActivate') : t('course:activate'))) return
    setError(null)
    try {
      await mutation.mutateAsync({ activated: !activated })
      enqueueSnackbar(activated ? t('course:courseClosed') : t('course:courseActivated'), { variant: 'success' })
    } catch (err: any) {
      setError(err.message || t('error:unexpected'))
    }
  }

  return (
    <Box sx={[cardSx, (theme) => ({ borderColor: alpha(theme.palette[tone].main, 0.4) })]} data-testid="course-status-card">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
        <Box
          aria-hidden
          sx={(theme) => ({
            display: 'flex',
            p: 1.25,
            borderRadius: '8px',
            flexShrink: 0,
            color: theme.palette[tone].main,
            backgroundColor: alpha(theme.palette[tone].main, 0.12),
          })}
        >
          <PowerSettingsNewIcon />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" component="h5" fontWeight="bold">
            {t('course:courseStatus', { status })}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {description}
          </Typography>
        </Box>
        {!ended && (
          <GreenButton
            startIcon={activated ? <PowerSettingsNewIcon /> : <PlayArrowOutlinedIcon />}
            onClick={toggleActivated}
            sx={{
              width: { xs: '100%', md: 'auto' },
              ...(activated && { backgroundColor: RED.main, '&:hover': { backgroundColor: RED.dark } }),
            }}
            data-testid={activated ? 'course-deactivate-button' : 'course-activate-button'}
          >
            {activated ? t('course:closeCourse') : t('course:activateCourse')}
          </GreenButton>
        )}
      </Box>
      <FormError error={error} />
    </Box>
  )
}

export default CourseStatusCard
