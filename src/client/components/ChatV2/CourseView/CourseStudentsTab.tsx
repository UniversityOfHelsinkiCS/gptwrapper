import { Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import CourseSection from './CourseSection'
import CourseStudents from './CourseStudents'
import { useCourseView } from './CourseView'

/** Usage statistics and students of a course, for its teachers. */
const CourseStudentsTab = () => {
  const { t } = useTranslation()
  const { course, canManage, isAdmin, tabPath } = useCourseView()

  if (!canManage) return <Navigate to={tabPath('settings')} replace />

  return (
    <CourseSection section="students" title={t('course:students')} description={t('course:studentsInfo')}>
      <CourseStudents course={course} isAdmin={isAdmin} />
    </CourseSection>
  )
}

export default CourseStudentsTab
