import type React from 'react'
import { Box, Chip, IconButton, Tooltip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import SchoolIcon from '@mui/icons-material/School'
import TagIcon from '@mui/icons-material/Tag'
import EventAvailableIcon from '@mui/icons-material/EventAvailable'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import { getLanguageValue } from '@shared/utils'
import type { Course } from '../../../types'
import { formatDate } from '../util'

type CourseHeaderProps = {
  course: Course
  /** Teachers see whether the course is active */
  canManage: boolean
  titleId?: string
  titleTestId?: string
  /** The title can take focus, so that focus can be moved to it when the view opens */
  focusableTitle?: boolean
  showIcon?: boolean
  /** Put at the end of the title row */
  action?: React.ReactNode
}

/** The course's name, status and link to its course page. */
const CourseHeader = ({ course, canManage, titleId, titleTestId, focusableTitle, showIcon, action }: CourseHeaderProps) => {
  const { t, i18n } = useTranslation()
  const name = getLanguageValue(course.name, i18n.language)
  const courseEnded = course.status === 'EXPIRED'

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 1, mb: 2, ml: 1 }}>
        {showIcon && <SchoolIcon color="primary" fontSize="large" />}
        <Typography
          id={titleId}
          tabIndex={focusableTitle ? -1 : undefined}
          variant="h4"
          component="h3"
          fontWeight="bold"
          data-testid={titleTestId}
          sx={{ wordBreak: 'break-word', hyphens: 'auto' }}
        >
          {name}
        </Typography>
        {canManage && !courseEnded && (
          <Chip
            size="small"
            data-testid="course-status-chip"
            data-active={course.activated ? 'true' : 'false'}
            label={course.activated ? t('course:statusActive') : t('course:statusClosed')}
            color={course.activated ? 'success' : 'error'}
            variant="filled"
            sx={{ fontWeight: 600 }}
          />
        )}
        {courseEnded && (
          <Tooltip title={t('chat:courseChatEndedInfo')} describeChild>
            <Chip
              tabIndex={0}
              label={t('chat:courseChatEnded')}
              color="error"
              size="small"
              icon={<InfoOutlinedIcon fontSize="small" />}
              sx={{ fontWeight: 600 }}
            />
          </Tooltip>
        )}
        {course.courseUnitRealisationTypeUrn && course.courseId && (
          <Tooltip title={t('course:goToCoursePage')}>
            <IconButton
              aria-label={`${t('course:goToCoursePage')} (${t('accessibility:opensInNewTab')})`}
              href={`https://studies.helsinki.fi/kurssit/toteutus/${course.courseId}`}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="go-to-course-page-link"
            >
              <OpenInNewIcon color="primary" />
            </IconButton>
          </Tooltip>
        )}
        {action && <Box sx={{ ml: 'auto' }}>{action}</Box>}
      </Box>
    </>
  )
}

/** The course's code and activity period. */
export const CourseDetails = ({ course }: { course: Course }) => {
  const code = course.courseUnits?.[0]?.code

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', color: 'text.secondary', mb: 3 }} data-testid="course-details">
      {code && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <TagIcon fontSize="small" />
          <Typography variant="body2">{code}</Typography>
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <EventAvailableIcon fontSize="small" />
        <Typography variant="body2">{formatDate(course.activityPeriod)}</Typography>
      </Box>
    </Box>
  )
}

export default CourseHeader
