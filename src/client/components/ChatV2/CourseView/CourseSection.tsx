import type React from 'react'
import { Box, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { OutlineButtonBlue } from '../general/Buttons'
import { CourseSectionIcon, useCourseView, type CourseViewSection } from './CourseView'

export const COURSE_SECTION_HEADING_ID = 'course-section-heading'

/** A section of a course view in its right panel: a heading, the content, and on mobile the way back to the list. */
type CourseSectionProps = {
  section: Exclude<CourseViewSection, 'prompts'>
  title: string
  description?: string
  badge?: React.ReactNode
  children: React.ReactNode
}

const CourseSection = ({ section, title, description, badge, children }: CourseSectionProps) => {
  const { t } = useTranslation()
  const { isMobile, backToList } = useCourseView()

  return (
    <Box role="region" aria-labelledby={COURSE_SECTION_HEADING_ID} sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
      {isMobile && (
        <Box sx={{ mt: 1 }}>
          <OutlineButtonBlue onClick={backToList} data-testid="course-view-back-to-menu">
            <ArrowBackIcon />
            {t('course:backToCourseMenu')}
          </OutlineButtonBlue>
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1, mb: description ? 0.5 : 2 }}>
        <CourseSectionIcon section={section} />
        <Typography id={COURSE_SECTION_HEADING_ID} variant="h5" component="h4" fontWeight="bold">
          {title}
        </Typography>
        {badge && <Box sx={{ ml: 'auto' }}>{badge}</Box>}
      </Box>
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {description}
        </Typography>
      )}
      {children}
    </Box>
  )
}

export default CourseSection
