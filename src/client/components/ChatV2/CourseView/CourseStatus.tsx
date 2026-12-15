import { Box, Typography, type Theme } from '@mui/material'
import type { TFunction } from 'i18next'
import type { Course } from '../../../types'

export const courseStatusLabel = (course: Pick<Course, 'status'>, t: TFunction) => {
  if (course.status === 'EXPIRED') return t('chat:courseChatEnded')
  if (course.status === 'ACTIVATED') return t('course:statusActive')
  return t('course:statusClosed')
}

const dotColor = (course: Pick<Course, 'status'>) => (theme: Theme) => {
  const dark = theme.palette.mode === 'dark'
  if (course.status === 'EXPIRED') return dark ? theme.palette.grey[600] : theme.palette.grey[400]
  if (course.status === 'ACTIVATED') return dark ? '#13ba1c' : theme.palette.success.main
  return dark ? '#f44336' : theme.palette.error.main
}

/** The course's status as a coloured dot and its name in text, so that it is not told by colour alone. */
export const CourseStatusBadge = ({ course, t }: { course: Pick<Course, 'status'>; t: TFunction }) => (
  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
    <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: dotColor(course) }} />
    <Typography variant="body2" component="span" color="text.secondary">
      {courseStatusLabel(course, t)}
    </Typography>
  </Box>
)
