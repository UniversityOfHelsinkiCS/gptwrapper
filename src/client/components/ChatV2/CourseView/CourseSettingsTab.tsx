import { useTranslation } from 'react-i18next'
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined'
import { CourseActivityPeriodEditor } from '../../Courses/Course/CourseActivityPeriodEditor'
import CourseCard from './CourseCard'
import CourseDiscussions from './CourseDiscussions'
import { CourseDetails } from './CourseHeader'
import CourseSection from './CourseSection'
import CourseStatusCard from './CourseStatusCard'
import CourseTeachers from './CourseTeachers'
import { useCourseView } from './CourseView'

const CourseSettingsTab = () => {
  const { t } = useTranslation()
  const { course, canManage, refetchCourse } = useCourseView()

  return (
    <CourseSection section="settings" title={canManage ? t('course:infoAndSettings') : t('course:courseInfo')}>
      <CourseDetails course={course} />
      {canManage && (
        <>
          <CourseStatusCard course={course} />
          <CourseActivityPeriodEditor course={course} />
        </>
      )}
      <CourseTeachers course={course} canManage={canManage} onChange={refetchCourse} />
      {canManage && <CourseDiscussions course={course} />}
      {!canManage && course.saveDiscussions && (
        <CourseCard icon={<ForumOutlinedIcon color="primary" aria-hidden />} title={t('course:discussionSaving')} description={t('course:isSavedNotOptOut')} />
      )}
    </CourseSection>
  )
}

export default CourseSettingsTab
