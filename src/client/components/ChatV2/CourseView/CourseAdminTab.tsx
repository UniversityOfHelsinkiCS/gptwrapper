import { Box, Link, Typography } from '@mui/material'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import { alpha } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink, Navigate } from 'react-router-dom'
import { useTokensEnforced } from '../../../hooks/useUsageEnforcement'
import { accessibleTextColor } from '../../../theme'
import { CourseBudgetBonusEditor } from '../../Courses/Course/CourseBudgetBonusEditor'
import { CourseTokenLimitEditor } from '../../Courses/Course/CourseTokenLimitEditor'
import { ResearchCourseToggle } from '../../Courses/Course/ResearchCourseToggle'
import { useConfirmDiscardChanges } from '../../Prompt/context'
import CourseCard from './CourseCard'
import CourseSection from './CourseSection'
import { useCourseView } from './CourseView'

const AdminOnlyBadge = () => {
  const { t } = useTranslation()
  return (
    <Box
      sx={(theme) => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1.5,
        py: 0.5,
        borderRadius: '16px',
        typography: 'body2',
        fontWeight: 600,
        color: accessibleTextColor(theme, 'warning'),
        backgroundColor: alpha(theme.palette.warning.main, 0.1),
      })}
    >
      <LockOutlinedIcon aria-hidden sx={{ fontSize: '1rem' }} />
      {t('course:adminOnly')}
    </Box>
  )
}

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
    <CourseSection section="admin" title={t('common:admin')} description={t('course:adminInfo')} badge={<AdminOnlyBadge />}>
      <CourseCard title={t('course:courseSettings')}>
        <Box>
          <ResearchCourseToggle course={course} />
          {tokensEnforced && <CourseTokenLimitEditor key={course.courseId} course={course} />}
          <CourseBudgetBonusEditor key={course.courseId} course={course} />
        </Box>
      </CourseCard>

      <CourseCard title={t('course:adminViews')} titleId="course-admin-links">
        <Box component="ul" aria-labelledby="course-admin-links" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          <li>
            <Link
              component={RouterLink}
              to={`/admin/course-participants/${course.courseId}`}
              onClick={leaveGuard}
              underline="none"
              aria-describedby="course-admin-participants-info"
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1, mx: -1, borderRadius: '8px', '&:hover': { backgroundColor: 'action.hover' } }}
            >
              <Box aria-hidden sx={{ display: 'flex', p: 1, borderRadius: '8px', backgroundColor: 'action.selected', color: 'primary.main' }}>
                <PeopleOutlinedIcon fontSize="small" />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" component="span" fontWeight={600} sx={{ display: 'block', textDecoration: 'underline' }}>
                  {t('course:adminParticipants')}
                </Typography>
                <Typography id="course-admin-participants-info" variant="caption" component="span" color="text.secondary" sx={{ display: 'block' }}>
                  {t('course:opensAdminView')}
                </Typography>
              </Box>
              <ArrowForwardIcon aria-hidden fontSize="small" sx={{ color: 'text.secondary' }} />
            </Link>
          </li>
        </Box>
      </CourseCard>
    </CourseSection>
  )
}

export default CourseAdminTab
