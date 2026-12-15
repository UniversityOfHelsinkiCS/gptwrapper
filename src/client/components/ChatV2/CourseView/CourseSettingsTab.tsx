import { Box } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { CourseActivityPeriodEditor } from '../../Courses/Course/CourseActivityPeriodEditor'
import CourseDiscussions from './CourseDiscussions'
import { CourseDetails } from './CourseHeader'
import CourseSection from './CourseSection'
import CourseTeachers from './CourseTeachers'
import { useCourseView } from './CourseView'
import { sectionSx } from './members'

/**
 * Course information for everyone on the course: its code, activity period and teachers. Its teachers also get
 * the settings here: activity period (activation), adding teachers and the saved discussions.
 */
const CourseSettingsTab = () => {
  const { t } = useTranslation()
  const { course, canManage, refetchCourse } = useCourseView()

  return (
    <CourseSection section="settings" title={canManage ? t('course:infoAndSettings') : t('course:courseInfo')}>
      <CourseDetails course={course} />
      {canManage && (
        <Box sx={{ ...sectionSx, p: 0 }}>
          <CourseActivityPeriodEditor course={course} />
        </Box>
      )}
      <CourseTeachers course={course} canManage={canManage} onChange={refetchCourse} />
      {canManage && <CourseDiscussions course={course} />}
    </CourseSection>
  )
}

export default CourseSettingsTab
