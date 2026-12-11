import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Avatar,
  Box,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { useTranslation } from 'react-i18next'
import { enqueueSnackbar } from '../common/Snackbar'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import SchoolIcon from '@mui/icons-material/School'
import ForumIcon from '@mui/icons-material/Forum'
import TagIcon from '@mui/icons-material/Tag'
import EventAvailableIcon from '@mui/icons-material/EventAvailable'
import BarChartIcon from '@mui/icons-material/BarChart'
import PeopleIcon from '@mui/icons-material/People'
import GroupsIcon from '@mui/icons-material/Groups'
import PersonAddIcon from '@mui/icons-material/PersonAdd'
import GroupAddIcon from '@mui/icons-material/GroupAdd'
import SearchIcon from '@mui/icons-material/Search'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import CloseIcon from '@mui/icons-material/Close'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import type { Course, Enrolment, Responsibility, User } from '../../types'
import useCourse, { useCourseEnrolments, useCoursePromptUsages, useCourseStatistics } from '../../hooks/useCourse'
import useCurrentUser from '../../hooks/useCurrentUser'
import useUserStatus from '../../hooks/useUserStatus'
import useUserUsages from '../../hooks/useUserUsage'
import { useResetChatInstanceUsageMutation } from '../../hooks/useChatInstanceUsageMutation'
import apiClient from '../../util/apiClient'
import { ariaSort } from '../../util/accessibility'
import { usagePercent, gaugeColorKey, formatTokens, UsageInfoButton } from './UsageSelector'
import { canManageCourse, formatDate, isCustomChatInstance } from './util'
import { OutlineButtonBlue, BlueButton } from './general/Buttons'
import { CourseActivityPeriodEditor } from '../Courses/Course/CourseActivityPeriodEditor'
import { ResearchCourseToggle } from '../Courses/Course/ResearchCourseToggle'
import { CourseTokenLimitEditor } from '../Courses/Course/CourseTokenLimitEditor'
import { CourseBudgetBonusEditor } from '../Courses/Course/CourseBudgetBonusEditor'
import DiscussionView from '../Courses/Course/Discussions'
import PromptUsageHistogram from '../Courses/Course/PromptUsageHistogram'
import { EnrolmentActionUserSearch, ResponsibilityActionUserSearch } from '../Admin/UserSearch'
import CancelIcon from '@mui/icons-material/Cancel'
import { visuallyHidden } from '@mui/utils'
import { StatusAnnouncer } from '../common/accessibility/StatusAnnouncer'
import ConfirmDialog from './general/ConfirmDialog'

const initialsOf = (lastName?: string, firstNames?: string) => {
  const a = firstNames?.trim()?.[0] ?? ''
  const b = lastName?.trim()?.[0] ?? ''
  return `${a}${b}`.toUpperCase()
}

const fullNameOf = (user: User) => `${user.firstNames ?? ''} ${user.lastName ?? ''}`.trim()

// responsibilities and enrolments carry their user with snake_case name fields
const memberNameOf = (member: Responsibility | Enrolment) => `${member.user.first_names ?? ''} ${member.user.last_name ?? ''}`.trim()

type PendingAction =
  | { kind: 'addTeacher'; user: User }
  | { kind: 'addStudent'; user: User }
  | { kind: 'removeTeacher'; responsibility: Responsibility }
  | { kind: 'removeStudent'; enrolment: Enrolment }

const targetUserIdOf = (action: PendingAction) => {
  switch (action.kind) {
    case 'addTeacher':
    case 'addStudent':
      return action.user.id
    case 'removeTeacher':
      return action.responsibility.user.id
    case 'removeStudent':
      return action.enrolment.user.id
  }
}

const actionButtonSx = {
  padding: '.2rem .6rem',
  fontSize: '0.8125rem',
}

const addButtonSx = {
  ...actionButtonSx,
  backgroundColor: 'primary.main',
  color: 'primary.contrastText',
  '&:hover': { backgroundColor: 'primary.dark' },
}

type SortKey = 'last_name' | 'weekly' | 'total'
type SortConfig = { key: SortKey; direction: 'asc' | 'desc' }

const CoursePreview = ({ course, refetchCourses, titleId }: { course: Course; refetchCourses?: () => void; titleId?: string }) => {
  const { i18n, t } = useTranslation()
  const { language } = i18n
  const { data: chatInstance, refetch: refetchCourse } = useCourse(course.courseId)
  const { user } = useCurrentUser()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))

  const courseResponsibilities = chatInstance?.responsibilities ?? course.responsibilities ?? []
  const canManage = canManageCourse(chatInstance ?? course)
  const isAdmin = Boolean(user?.isAdmin)
  const isCustomCourse = isCustomChatInstance(course)

  const { data: enrolmentsData } = useCourseEnrolments(course.courseId, canManage)
  const { stats, refetch: refetchStats } = useCourseStatistics(canManage ? course.courseId : undefined)
  const { data: promptUsages } = useCoursePromptUsages(canManage ? course.courseId : undefined)
  const { usageInfo } = useUserUsages()
  const { userStatus } = useUserStatus('general')
  const tokensEnforced = userStatus?.mode === 'tokens'

  const resetUsageMutation = useResetChatInstanceUsageMutation()

  const [responsibilities, setResponsibilities] = useState<Responsibility[]>(courseResponsibilities)
  const [enrolments, setEnrolments] = useState<Enrolment[]>(enrolmentsData ?? [])
  const [addTeacherOpen, setAddTeacherOpen] = useState(false)
  const [showAllTeachers, setShowAllTeachers] = useState(false)
  const [addStudentOpen, setAddStudentOpen] = useState(false)
  const [discussionsModalOpen, setDiscussionsModalOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'last_name', direction: 'asc' })
  const [statusMessage, setStatusMessage] = useState('')
  // kept after the dialog closes so that its texts do not change during the closing animation
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // user whose addition or removal is in progress, its action buttons are disabled meanwhile
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  // the first teacher chip revealed by "Show more" gets focus (WCAG 2.4.3)
  const firstRevealedTeacherRef = useRef<HTMLDivElement>(null)
  const focusRevealedTeacher = useRef(false)

  useEffect(() => {
    if (chatInstance && refetchCourses) refetchCourses()
  }, [chatInstance, refetchCourses])

  useEffect(() => {
    if (chatInstance?.responsibilities) setResponsibilities(chatInstance.responsibilities)
  }, [chatInstance?.responsibilities])

  useEffect(() => {
    if (enrolmentsData) setEnrolments(enrolmentsData)
  }, [enrolmentsData])

  useEffect(() => {
    if (showAllTeachers && focusRevealedTeacher.current) {
      focusRevealedTeacher.current = false
      firstRevealedTeacherRef.current?.focus()
    }
  }, [showAllTeachers])

  const currentCourseUsage = usageInfo?.courses.find((c) => c.courseId === course.courseId)

  const usageByUser = useMemo(() => {
    const map: Record<string, { id: string; usageCount: number; totalUsageCount: number }> = {}
    for (const u of stats?.usages ?? []) map[u.dataValues.userId] = u.dataValues
    return map
  }, [stats])

  const students = useMemo(
    () =>
      enrolments.map((enrolment) => ({
        enrolment,
        user: enrolment.user,
        usageId: usageByUser[enrolment.user.id]?.id,
        weekly: Math.round(usageByUser[enrolment.user.id]?.usageCount ?? 0),
        total: usageByUser[enrolment.user.id]?.totalUsageCount ?? 0,
      })),
    [enrolments, usageByUser],
  )

  const activeThisWeek = students.filter((s) => s.weekly > 0).length

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q
      ? students.filter(
          (s) => `${s.user.first_names ?? ''} ${s.user.last_name ?? ''}`.toLowerCase().includes(q) || (s.user.student_number ?? '').toLowerCase().includes(q),
        )
      : students
    const dir = sortConfig.direction === 'asc' ? 1 : -1
    return [...list].sort((a, b) => {
      if (sortConfig.key === 'last_name') return (a.user.last_name ?? '').localeCompare(b.user.last_name ?? '', 'fi', { sensitivity: 'base' }) * dir
      const av = sortConfig.key === 'weekly' ? a.weekly : a.total
      const bv = sortConfig.key === 'weekly' ? b.weekly : b.total
      return (av - bv) * dir
    })
  }, [students, search, sortConfig])

  if (!user) return null

  const requestSort = (key: SortKey) => {
    setSortConfig((prev) => ({ key, direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc' }))
  }

  const handleAddResponsible = async (target: User): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/responsibilities/assign`, { username: target.username })
      if (result.status !== 200) throw new Error()
      setResponsibilities((prev) => [...prev, result.data])
      const message = t('accessibility:teacherAdded', { name: fullNameOf(target) })
      setStatusMessage(message)
      enqueueSnackbar(message, { variant: 'success' })
      setAddTeacherOpen(false)
      refetchCourse()
      return true
    } catch {
      enqueueSnackbar(t('course:addTeacherFailed'), { variant: 'error' })
      return false
    }
  }

  const handleRemoveResponsibility = async (responsibility: Responsibility): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/responsibilities/remove`, { username: responsibility.user?.username })
      if (result.status !== 200) throw new Error()
      setResponsibilities((prev) => prev.filter((r) => r.id !== responsibility.id))
      setStatusMessage(t('accessibility:teacherRemoved', { name: memberNameOf(responsibility) }))
      refetchCourse()
      return true
    } catch {
      enqueueSnackbar(t('course:removeTeacherFailed'), { variant: 'error' })
      return false
    }
  }

  const handleAddEnrolment = async (target: User): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/enrolments/assign`, { username: target.username })
      if (result.status !== 200) throw new Error()
      setEnrolments((prev) => [...prev, result.data])
      const message = t('accessibility:studentAdded', { name: fullNameOf(target) })
      setStatusMessage(message)
      enqueueSnackbar(message, { variant: 'success' })
      setAddStudentOpen(false)
      return true
    } catch {
      enqueueSnackbar(t('course:addStudentFailed'), { variant: 'error' })
      return false
    }
  }

  const handleRemoveEnrolment = async (enrolment: Enrolment) => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/enrolments/remove`, { username: enrolment.user.username })
      if (result.status !== 200) throw new Error()
      setEnrolments((prev) => prev.filter((e) => e.id !== enrolment.id))
      setStatusMessage(t('accessibility:studentRemoved', { name: memberNameOf(enrolment) }))
    } catch {
      enqueueSnackbar(t('course:removeStudentFailed'), { variant: 'error' })
    }
  }

  const handleResetUsage = async (usageId: string) => {
    try {
      await resetUsageMutation.mutateAsync(usageId)
      await refetchStats()
      enqueueSnackbar(t('course:courseUpdated'), { variant: 'success' })
    } catch (error: any) {
      enqueueSnackbar(error.message, { variant: 'error' })
    }
  }

  const drawTeacherAction = (target: User) => {
    const existing = responsibilities.find((r) => r.user.id === target.id)
    return (
      <OutlineButtonBlue
        disabled={busyUserId === target.id}
        onClick={() => requestConfirm(existing ? { kind: 'removeTeacher', responsibility: existing } : { kind: 'addTeacher', user: target })}
        aria-haspopup="dialog"
        aria-label={t('accessibility:itemAction', { action: existing ? t('course:remove') : t('course:add'), item: fullNameOf(target) })}
        sx={existing ? actionButtonSx : addButtonSx}
      >
        {existing ? t('course:remove') : t('course:add')}
      </OutlineButtonBlue>
    )
  }

  const drawStudentAction = (target: User) => {
    const existing = enrolments.find((e) => e.user.id === target.id)
    return (
      <OutlineButtonBlue
        data-testid={existing ? `remove-student-${target.username}` : `add-student-${target.username}`}
        disabled={busyUserId === target.id}
        onClick={() => requestConfirm(existing ? { kind: 'removeStudent', enrolment: existing } : { kind: 'addStudent', user: target })}
        aria-haspopup="dialog"
        aria-label={t('accessibility:itemAction', { action: existing ? t('course:remove') : t('course:add'), item: fullNameOf(target) })}
        sx={existing ? actionButtonSx : addButtonSx}
      >
        {existing ? t('course:remove') : t('course:add')}
      </OutlineButtonBlue>
    )
  }

  const requestConfirm = (action: PendingAction) => {
    setPendingAction(action)
    setConfirmOpen(true)
  }

  const handleConfirm = async () => {
    if (!pendingAction) return
    setConfirmOpen(false)
    setBusyUserId(targetUserIdOf(pendingAction))
    try {
      if (pendingAction.kind === 'addTeacher') {
        const added = await handleAddResponsible(pendingAction.user)
        if (added) document.getElementById('toggle-add-teacher-view')?.focus()
      }
      if (pendingAction.kind === 'addStudent') {
        const added = await handleAddEnrolment(pendingAction.user)
        if (added) document.getElementById('toggle-add-student-view')?.focus()
      }
      if (pendingAction.kind === 'removeStudent') await handleRemoveEnrolment(pendingAction.enrolment)
      if (pendingAction.kind === 'removeTeacher') {
        const removed = await handleRemoveResponsibility(pendingAction.responsibility)
        if (removed) document.getElementById('toggle-add-teacher-view')?.focus()
      }
    } finally {
      setBusyUserId(null)
    }
  }

  const confirmDialogTexts = (action: PendingAction | null) => {
    switch (action?.kind) {
      case 'addTeacher':
        return {
          title: t('course:confirmAddTeacherTitle'),
          message: t('course:confirmAddTeacher', { name: fullNameOf(action.user) }),
          confirmText: t('course:add'),
        }
      case 'addStudent':
        return {
          title: t('course:confirmAddStudentTitle'),
          message: t('course:confirmAddStudent', { name: fullNameOf(action.user) }),
          confirmText: t('course:add'),
        }
      case 'removeTeacher':
        return { title: t('course:confirmRemoval'), message: t('course:confirmRemoveTeacher', { name: memberNameOf(action.responsibility) }) }
      case 'removeStudent':
        return { title: t('course:confirmRemoval'), message: t('course:confirmRemoveStudent', { name: memberNameOf(action.enrolment) }) }
      default:
        return { title: '', message: '' }
    }
  }
  const { title: confirmTitle, message: confirmMessage, confirmText } = confirmDialogTexts(pendingAction)

  const activeCourse: Course = chatInstance ? chatInstance : course
  const activated = activeCourse.activated
  const courseEnded = activeCourse.status === 'EXPIRED'
  const showDiscussions = canManage && activeCourse.saveDiscussions

  return (
    <>
      <StatusAnnouncer message={statusMessage} />
      <ConfirmDialog
        open={confirmOpen}
        title={confirmTitle}
        message={confirmMessage}
        confirmText={confirmText}
        confirmColor={confirmText ? 'primary' : 'error'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
      />
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: '12px', overflow: 'auto', maxHeight: '100%', mb: 2 }}>
        {/* Title */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
          <SchoolIcon color="primary" fontSize="large" />
          <Typography
            id={titleId}
            variant="h4"
            component="h3"
            fontWeight="bold"
            data-testid={`course-preview-title-for-${course.name[language]}`}
            sx={{ wordBreak: 'break-word', hyphens: 'auto' }}
          >
            {course.name[language]}
          </Typography>
          {canManage && !courseEnded && (
            <Chip
              size="small"
              data-testid="course-status-chip"
              data-active={activated ? 'true' : 'false'}
              label={activated ? t('course:statusActive') : t('course:statusClosed')}
              color={activated ? 'success' : 'error'}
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
        </Box>

        {/* Subtitle: code + open dates */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', color: 'text.secondary', mt: 1, mb: showDiscussions ? 2 : 3 }}>
          {course.courseUnits?.[0]?.code && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <TagIcon fontSize="small" />
              <Typography variant="body2">{course.courseUnits[0].code}</Typography>
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <EventAvailableIcon fontSize="small" />
            <Typography variant="body2">{formatDate(activeCourse.activityPeriod)}</Typography>
          </Box>
        </Box>

        {/* Actions */}
        {showDiscussions && (
          <Box sx={{ mb: 3 }}>
            <OutlineButtonBlue
              aria-haspopup="dialog"
              startIcon={<ForumIcon />}
              onClick={() => setDiscussionsModalOpen(true)}
              data-testid="open-course-discussions-button"
            >
              {t('course:openDiscussions')}
            </OutlineButtonBlue>
          </Box>
        )}

        {/* Activity period editor (managers) */}
        {canManage && (
          <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '8px', mb: 3 }}>
            <CourseActivityPeriodEditor course={activeCourse} />
          </Box>
        )}

        {/* Research course toggle (admins) */}
        {isAdmin && <ResearchCourseToggle course={activeCourse} />}

        {/* Token limit (admins) */}
        {isAdmin && tokensEnforced && <CourseTokenLimitEditor key={`${activeCourse.courseId}:${activeCourse.usageLimit}`} course={activeCourse} />}

        {/* Budget bonus (admins) */}
        {isAdmin && <CourseBudgetBonusEditor key={`${activeCourse.courseId}:${activeCourse.budgetBonusPercent}`} course={activeCourse} />}

        {/* Personal usage card */}
        {currentCourseUsage &&
          (() => {
            const { usage, limit } = currentCourseUsage
            const percent = usagePercent(usage, limit)
            return (
              <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '8px', p: 2, mb: 3 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, mb: 1.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <BarChartIcon color="primary" />
                    <Typography variant="subtitle1" component="h4" fontWeight="bold">
                      {t('status:usageTitle')}
                    </Typography>
                    <UsageInfoButton />
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {formatTokens(usage)} / {formatTokens(limit)} {t('status:tokens')}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <LinearProgress
                    variant="determinate"
                    aria-label={t('status:usageTitle')}
                    color={gaugeColorKey(percent)}
                    value={percent}
                    sx={{ height: 12, borderRadius: 6, flex: 1 }}
                  />
                  <Typography variant="body2" fontWeight={600} sx={{ minWidth: 45, textAlign: 'right' }}>
                    {percent} %
                  </Typography>
                </Box>
              </Box>
            )
          })()}

        {/* Stats (managers) */}
        {canManage && stats && (
          <Box sx={{ mb: 3 }} data-testid="students-stats-container">
            <Typography component="h4" sx={visuallyHidden}>
              {t('course:statistics')}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: 1.5, mb: 3 }}>
              <StatTile value={enrolments.length} label={t('course:enrolledStudents')} />
              <StatTile value={stats.usagePercentage ? `${Math.round(stats.usagePercentage * 100 * 10) / 10} %` : '0 %'} label={t('course:haveUsedCurre')} />
              <StatTile value={Math.round(stats.average || 0)} label={t('course:avgTokensPerStudent')} />
              <StatTile value={activeThisWeek} label={t('course:activeThisWeek')} accent="secondary" />
            </Box>
            <PromptUsageHistogram promptUsages={promptUsages ?? []} activityPeriod={course.activityPeriod} />
          </Box>
        )}

        {/* Teachers */}
        <Divider sx={{ mb: 2 }} />
        <Box sx={{ mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
            <PeopleIcon sx={{ color: 'text.secondary' }} />
            <Typography id="teachers-header" variant="subtitle1" component="h4" fontWeight="bold">
              {t('course:teachers')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              ({responsibilities.length})
            </Typography>
            {canManage && (
              <OutlineButtonBlue
                id="toggle-add-teacher-view"
                sx={{ ml: 'auto' }}
                startIcon={<PersonAddIcon />}
                onClick={() => setAddTeacherOpen((open) => !open)}
                data-testid="toggle-add-teacher-view"
              >
                {addTeacherOpen ? t('common:close') : t('course:addTeacher')}
              </OutlineButtonBlue>
            )}
          </Box>
          {addTeacherOpen ? (
            <ResponsibilityActionUserSearch
              autoFocus
              courseId={course.courseId as string}
              actionText={t('course:add')}
              drawActionComponent={drawTeacherAction}
            />
          ) : (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
              {responsibilities
                .slice()
                .sort((a, b) => (a.user.last_name ?? '').localeCompare(b.user.last_name ?? '', 'fi', { sensitivity: 'base' }))
                .slice(0, showAllTeachers ? undefined : 5)
                .map((responsibility, index) => {
                  const name = `${responsibility.user.last_name ?? ''} ${responsibility.user.first_names?.split(' ')[0] ?? ''}`.trim()
                  // Only deletable chips get role="button"; aria-label is prohibited on the plain div otherwise
                  const deletable = canManage && Boolean(responsibility.createdByUserId)
                  // "Show more" moves focus to the first revealed chip, a plain chip needs tabIndex -1 to take it
                  const firstRevealed = index === 5
                  return (
                    <Chip
                      key={responsibility.id}
                      ref={firstRevealed ? firstRevealedTeacherRef : undefined}
                      tabIndex={firstRevealed && !deletable ? -1 : undefined}
                      // Deleting the chip (Backspace/Delete) opens the confirmation dialog
                      aria-haspopup={deletable ? 'dialog' : undefined}
                      sx={{ '& .MuiChip-avatar': { bgcolor: 'primary.main', color: 'primary.contrastText' } }}
                      avatar={<Avatar>{initialsOf(responsibility.user.last_name, responsibility.user.first_names)}</Avatar>}
                      label={name}
                      onDelete={deletable ? () => requestConfirm({ kind: 'removeTeacher', responsibility }) : undefined}
                      deleteIcon={<CloseIcon />}
                      variant="outlined"
                      aria-label={deletable ? [name, t('accessibility:removeChip')].filter(Boolean).join(', ') : undefined}
                    />
                  )
                })}
              {responsibilities.length > 5 && (
                <Chip
                  variant="outlined"
                  color="primary"
                  sx={(theme) => theme.applyStyles('dark', { color: theme.palette.toskaDark.contrastText, borderColor: theme.palette.text.secondary })}
                  onClick={() => {
                    if (!showAllTeachers) focusRevealedTeacher.current = true
                    setShowAllTeachers((open) => !open)
                  }}
                  label={showAllTeachers ? t('course:showLess') : t('course:showMore', { count: responsibilities.length - 5 })}
                  data-testid="toggle-show-all-teachers"
                  aria-describedby="teachers-header"
                />
              )}
            </Box>
          )}
        </Box>

        {/* Students (managers) */}

        {canManage && (
          <Box>
            <Divider sx={{ mb: 2 }} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
              <GroupsIcon sx={{ color: 'text.secondary' }} />
              <Typography id="students-header" variant="subtitle1" component="h4" fontWeight="bold">
                {t('course:students')}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                ({students.length})
              </Typography>
              <Box sx={{ flex: 1 }} />
              {!addStudentOpen && (
                <TextField
                  size="small"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  label={t('course:searchStudents')}
                  slotProps={{
                    input: {
                      startAdornment: <SearchIcon fontSize="small" sx={{ color: 'text.secondary', mr: 1 }} />,
                    },
                    inputLabel: { shrink: true },
                  }}
                  sx={{ width: 320, maxWidth: '100%' }}
                />
              )}

              {isAdmin && isCustomCourse && (
                <BlueButton
                  id="toggle-add-student-view"
                  startIcon={<GroupAddIcon />}
                  onClick={() => setAddStudentOpen((open) => !open)}
                  data-testid="toggle-add-student-view"
                >
                  {addStudentOpen ? t('common:close') : t('course:addNewStudent')}
                </BlueButton>
              )}
            </Box>

            {addStudentOpen && isAdmin && isCustomCourse ? (
              <EnrolmentActionUserSearch autoFocus courseId={course.courseId as string} actionText={t('course:add')} drawActionComponent={drawStudentAction} />
            ) : (
              <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '8px', overflow: 'auto' }}>
                <Table size="small" data-testid="students-table">
                  <TableHead>
                    <TableRow sx={{ backgroundColor: 'background.subtle' }}>
                      <TableCell>#</TableCell>
                      <TableCell>{t('admin:studentNumber')}</TableCell>
                      <TableCell aria-sort={ariaSort(sortConfig.key === 'last_name', sortConfig.direction)}>
                        <TableSortLabel
                          active={sortConfig.key === 'last_name'}
                          direction={sortConfig.direction}
                          onClick={() => requestSort('last_name')}
                          data-testid="sort-by-last-name"
                        >
                          {t('admin:name')}
                        </TableSortLabel>
                      </TableCell>
                      <TableCell align="center" aria-sort={ariaSort(sortConfig.key === 'weekly', sortConfig.direction)}>
                        <TableSortLabel
                          active={sortConfig.key === 'weekly'}
                          direction={sortConfig.direction}
                          onClick={() => requestSort('weekly')}
                          data-testid="sort-by-usage"
                        >
                          {t('course:weeklyUsage')}
                        </TableSortLabel>
                      </TableCell>
                      <TableCell align="center" aria-sort={ariaSort(sortConfig.key === 'total', sortConfig.direction)}>
                        <TableSortLabel
                          active={sortConfig.key === 'total'}
                          direction={sortConfig.direction}
                          onClick={() => requestSort('total')}
                          data-testid="sort-by-total-usage"
                        >
                          {t('admin:totalUsage')}
                        </TableSortLabel>
                      </TableCell>
                      {isAdmin && isCustomCourse && <TableCell align="center">{t('course:remove')}</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody data-testid="students-table-body">
                    {filteredStudents.map((s, idx) => (
                      <TableRow key={s.enrolment.id} data-testid={`student-row-${s.user.id}`}>
                        <TableCell sx={{ color: 'text.secondary' }}>{idx + 1}</TableCell>
                        <TableCell data-testid="student-number">{s.user.student_number}</TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Avatar sx={{ width: 26, height: 26, fontSize: 12, bgcolor: 'primary.main', color: 'primary.contrastText' }}>
                              {initialsOf(s.user.last_name, s.user.first_names)}
                            </Avatar>
                            {`${s.user.last_name ?? ''} ${s.user.first_names ?? ''}`.trim()}
                          </Box>
                        </TableCell>
                        <TableCell align="center" data-testid="student-usage">
                          {s.weekly}
                        </TableCell>
                        <TableCell align="right" data-testid="student-total-usage">
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'flex-end',
                            }}
                          >
                            <Box sx={{ minWidth: 40, textAlign: 'center' }}>{s.total}</Box>

                            <Box sx={{ width: 40, ml: 1 }}>
                              {isAdmin && s.usageId && s.weekly > 0 && (
                                <Tooltip title={t('course:resetWeeklyUsage')}>
                                  <IconButton
                                    size="small"
                                    onClick={() => handleResetUsage(s.usageId as string)}
                                    aria-label={t('accessibility:itemAction', {
                                      action: t('course:resetWeeklyUsage'),
                                      item: `${s.user.last_name ?? ''} ${s.user.first_names ?? ''}`.trim(),
                                    })}
                                    data-testid={`reset-usage-${s.user.id}`}
                                  >
                                    <RestartAltIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              )}
                            </Box>
                          </Box>
                        </TableCell>
                        {isAdmin && isCustomCourse && (
                          <TableCell align="right">
                            <Tooltip arrow placement="top" title={t('course:remove')}>
                              <IconButton
                                aria-haspopup="dialog"
                                size="small"
                                onClick={() => {
                                  const existing = enrolments.find((e) => e.user.id === s.user.id)
                                  if (existing) requestConfirm({ kind: 'removeStudent', enrolment: existing })
                                }}
                                aria-label={t('accessibility:itemAction', {
                                  action: t('course:remove'),
                                  item: `${s.user.last_name ?? ''} ${s.user.first_names ?? ''}`.trim(),
                                })}
                              >
                                <CancelIcon fontSize="small" color="primary" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {filteredStudents.length === 0 && (
                  <Box sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>
                    <Typography variant="body2">{t('course:noStudentsMatch')}</Typography>
                  </Box>
                )}
              </Box>
            )}
          </Box>
        )}
      </Paper>
      <Dialog
        open={discussionsModalOpen}
        onClose={() => setDiscussionsModalOpen(false)}
        fullWidth
        maxWidth="lg"
        fullScreen={isMobile}
        data-testid="course-discussions-dialog"
      >
        <DialogTitle sx={{ pr: 7 }} id="discussions-modal-title">
          {t('course:discussions')}
        </DialogTitle>
        <IconButton
          onClick={() => setDiscussionsModalOpen(false)}
          aria-label={t('common:close')}
          aria-describedby="discussions-modal-title"
          sx={{ position: 'absolute', right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
        <DialogContent dividers>
          <DiscussionView courseId={course.courseId} />
        </DialogContent>
      </Dialog>
    </>
  )
}

const StatTile = ({ value, label, accent = 'primary' }: { value: string | number; label: string; accent?: 'primary' | 'secondary' }) => (
  <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '8px', p: 2 }}>
    <Typography variant="h5" component="p" fontWeight="bold" color={`${accent}.main`} lineHeight={1.1}>
      {value}
    </Typography>
    <Typography variant="caption" color="text.secondary">
      {label}
    </Typography>
  </Box>
)

export default CoursePreview
