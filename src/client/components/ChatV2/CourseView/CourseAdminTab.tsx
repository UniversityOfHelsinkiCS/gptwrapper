import { Box, Link, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink, Navigate } from 'react-router-dom'
import { useTokensEnforced } from '../../../hooks/useUsageEnforcement'
import { AdminBox, AdminBoxChipContext } from '../../Courses/Course/AdminBox'
import { CourseBudgetBonusEditor } from '../../Courses/Course/CourseBudgetBonusEditor'
import { CourseTokenLimitEditor } from '../../Courses/Course/CourseTokenLimitEditor'
import { ResearchCourseToggle } from '../../Courses/Course/ResearchCourseToggle'
import { useConfirmDiscardChanges } from '../../Prompt/context'
import CourseSection from './CourseSection'
import { useCourseView } from './CourseView'

/** Admin-only controls of a course, and links to the admin views of it. The section's heading says they are admin-only, so the boxes leave out their chips. */
const CourseAdminTab = () => {
  const { t } = useTranslation()
  const { course, isAdmin, tabPath } = useCourseView()
  const tokensEnforced = useTokensEnforced()
  const confirmDiscardChanges = useConfirmDiscardChanges()

  if (!isAdmin) return <Navigate to={tabPath('settings')} replace />

  const leaveGuard = (event: React.MouseEvent) => {
    if (!confirmDiscardChanges()) event.preventDefault()
  }

  return (
    <CourseSection section="admin" title={t('common:admin')}>
      <AdminBoxChipContext.Provider value={false}>
        <ResearchCourseToggle course={course} />
        {tokensEnforced && <CourseTokenLimitEditor key={`${course.courseId}:${course.usageLimit}`} course={course} />}
        <CourseBudgetBonusEditor key={`${course.courseId}:${course.budgetBonusPercent}`} course={course} />
        <AdminBox
          header={
            <Typography id="course-admin-links" variant="body2" component="h4" fontWeight="bold">
              {t('course:adminViews')}
            </Typography>
          }
        >
          <Box component="ul" aria-labelledby="course-admin-links" sx={{ m: 0, mb: 1, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <li>
              <Link component={RouterLink} to={`/admin/course-participants/${course.courseId}`} onClick={leaveGuard} color="text.primary">
                {t('course:adminParticipants')}
              </Link>
            </li>
          </Box>
        </AdminBox>
      </AdminBoxChipContext.Provider>
    </CourseSection>
  )
}

export default CourseAdminTab
