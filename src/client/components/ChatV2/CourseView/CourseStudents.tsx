import { useEffect, useMemo, useState } from 'react'
import {
  Avatar,
  Box,
  IconButton,
  LinearProgress,
  Link,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useTranslation } from 'react-i18next'
import CloseIcon from '@mui/icons-material/Close'
import GroupAddIcon from '@mui/icons-material/GroupAdd'
import SearchIcon from '@mui/icons-material/Search'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import CancelIcon from '@mui/icons-material/Cancel'
import { visuallyHidden } from '@mui/utils'
import type { Course, Enrolment, User } from '../../../types'
import { useCourseEnrolments, useCoursePromptUsages, useCourseStatistics } from '../../../hooks/useCourse'
import { useTokensEnforced } from '../../../hooks/useUsageEnforcement'
import { useResetChatInstanceUsageMutation } from '../../../hooks/useChatInstanceUsageMutation'
import apiClient from '../../../util/apiClient'
import queryClient from '../../../util/queryClient'
import { ariaSort } from '../../../util/accessibility'
import { enqueueSnackbar } from '../../common/Snackbar'
import { ScrollableRegion } from '../../common/accessibility/ScrollableRegion'
import { StatusAnnouncer } from '../../common/accessibility/StatusAnnouncer'
import { EnrolmentActionUserSearch } from '../../Admin/UserSearch'
import PromptUsageHistogram from '../../Courses/Course/PromptUsageHistogram'
import { BlueButton, OutlineButtonBlue } from '../general/Buttons'
import ConfirmDialog from '../general/ConfirmDialog'
import { isCustomChatInstance } from '../util'
import CourseCard, { CountBadge, cardSx } from './CourseCard'
import { actionButtonSx, addButtonSx, fullNameOf, initialsOf, memberNameOf } from './members'

type PendingAction = { kind: 'add'; user: User } | { kind: 'remove'; enrolment: Enrolment }

type SortKey = 'last_name' | 'weekly' | 'total'
type SortConfig = { key: SortKey; direction: 'asc' | 'desc' }

type StatTileProps = { label: string; value: string; unit: string; /** 0–100, drawn as a bar */ percent?: number; muted?: boolean }

const StatTile = ({ label, value, unit, percent, muted }: StatTileProps) => (
  <Box sx={{ ...cardSx, p: 2, mb: 0 }}>
    <Typography variant="body2" color="text.secondary" fontWeight={600}>
      {label}
    </Typography>
    <Typography variant="h4" component="div" fontWeight="bold" color={muted ? 'text.secondary' : 'text.primary'}>
      {value}
    </Typography>
    {/* The bar repeats the percentage above it */}
    {percent !== undefined && <LinearProgress aria-hidden variant="determinate" value={Math.min(percent, 100)} sx={{ my: 0.75, height: 6, borderRadius: 3 }} />}
    <Typography variant="body2" color="text.secondary">
      {unit}
    </Typography>
  </Box>
)

/**
 * Usage statistics and the students of a course, for its teachers. Admins can also reset a student's weekly usage, and
 * add and remove students of a custom course.
 */
const CourseStudents = ({ course, isAdmin }: { course: Course; isAdmin: boolean }) => {
  const { t, i18n } = useTranslation()
  const formatNumber = (value: number) => value.toLocaleString(i18n.language)
  const isCustomCourse = isCustomChatInstance(course)

  const { data: enrolmentsData } = useCourseEnrolments(course.courseId)
  const { stats, refetch: refetchStats } = useCourseStatistics(course.courseId)
  const { data: promptUsages } = useCoursePromptUsages(course.courseId)
  const tokensEnforced = useTokensEnforced()
  const resetUsageMutation = useResetChatInstanceUsageMutation()

  const [enrolments, setEnrolments] = useState<Enrolment[]>(enrolmentsData ?? [])
  const [addStudentOpen, setAddStudentOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'last_name', direction: 'asc' })
  // kept after the dialog closes so that its texts do not change during the closing animation
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // user whose addition or removal is in progress, its action buttons are disabled meanwhile
  const [busyUserId, setBusyUserId] = useState<string | null>(null)

  useEffect(() => {
    if (enrolmentsData) setEnrolments(enrolmentsData)
  }, [enrolmentsData])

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

  const searching = search.trim() !== ''
  const shownMessage = t('course:studentsShown', { shown: formatNumber(filteredStudents.length), all: formatNumber(students.length) })

  const clearSearch = () => {
    setSearch('')
    document.getElementById('students-search')?.focus()
  }

  // The count in the course's menu comes from the same query
  const refreshEnrolments = () => queryClient.invalidateQueries({ queryKey: ['enrolments', course.courseId] })

  const requestSort = (key: SortKey) => {
    setSortConfig((prev) => ({ key, direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc' }))
  }

  const handleAdd = async (target: User): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/enrolments/assign`, { username: target.username })
      if (result.status !== 200) throw new Error()
      setEnrolments((prev) => [...prev, result.data])
      refreshEnrolments()
      // Shown and announced by the snackbar: its announcer waits for the confirmation dialog to close and repeats
      // the message if moving the focus cuts it off, which a live region of this component does not
      enqueueSnackbar(t('accessibility:studentAdded', { name: fullNameOf(target) }), { variant: 'success' })
      setAddStudentOpen(false)
      return true
    } catch {
      enqueueSnackbar(t('course:addStudentFailed'), { variant: 'error' })
      return false
    }
  }

  const handleRemove = async (enrolment: Enrolment) => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/enrolments/remove`, { username: enrolment.user.username })
      if (result.status !== 200) throw new Error()
      setEnrolments((prev) => prev.filter((e) => e.id !== enrolment.id))
      refreshEnrolments()
      enqueueSnackbar(t('accessibility:studentRemoved', { name: memberNameOf(enrolment) }), { variant: 'success' })
      // The removed row and its button are gone, the search field stays
      document.getElementById('students-search')?.focus()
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

  const requestConfirm = (action: PendingAction) => {
    setPendingAction(action)
    setConfirmOpen(true)
  }

  const handleConfirm = async () => {
    if (!pendingAction) return
    setConfirmOpen(false)
    setBusyUserId(pendingAction.kind === 'add' ? pendingAction.user.id : pendingAction.enrolment.user.id)
    try {
      if (pendingAction.kind === 'add') {
        const added = await handleAdd(pendingAction.user)
        if (added) document.getElementById('toggle-add-student-view')?.focus()
      } else {
        await handleRemove(pendingAction.enrolment)
      }
    } finally {
      setBusyUserId(null)
    }
  }

  const drawStudentAction = (target: User) => {
    const existing = enrolments.find((e) => e.user.id === target.id)
    return (
      <OutlineButtonBlue
        data-testid={existing ? `remove-student-${target.username}` : `add-student-${target.username}`}
        disabled={busyUserId === target.id}
        onClick={() => requestConfirm(existing ? { kind: 'remove', enrolment: existing } : { kind: 'add', user: target })}
        aria-haspopup="dialog"
        aria-label={t('accessibility:itemAction', { action: existing ? t('course:remove') : t('course:add'), item: fullNameOf(target) })}
        sx={existing ? actionButtonSx : addButtonSx}
      >
        {existing ? t('course:remove') : t('course:add')}
      </OutlineButtonBlue>
    )
  }

  const confirmTexts =
    pendingAction?.kind === 'add'
      ? {
          title: t('course:confirmAddStudentTitle'),
          message: t('course:confirmAddStudent', { name: fullNameOf(pendingAction.user) }),
          confirmText: t('course:add'),
        }
      : pendingAction?.kind === 'remove'
        ? { title: t('course:confirmRemoval'), message: t('course:confirmRemoveStudent', { name: memberNameOf(pendingAction.enrolment) }) }
        : { title: '', message: '' }

  const canEditStudents = isAdmin && isCustomCourse

  return (
    <Box>
      <ConfirmDialog
        open={confirmOpen}
        title={confirmTexts.title}
        message={confirmTexts.message}
        confirmText={confirmTexts.confirmText}
        confirmColor={confirmTexts.confirmText ? 'primary' : 'error'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
      />

      {stats && (
        <Box data-testid="students-stats-container">
          <Typography component="h5" sx={visuallyHidden}>
            {t('course:statistics')}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 2, mb: 3 }}>
            <StatTile label={t('course:enrolled')} value={formatNumber(enrolments.length)} unit={t('course:studentsUnit')} />
            <StatTile
              label={t('course:haveUsedCurre')}
              value={(stats.usagePercentage || 0).toLocaleString(i18n.language, { style: 'percent', maximumFractionDigits: 1 })}
              percent={(stats.usagePercentage || 0) * 100}
              unit={t('course:studentsOfAll', { shown: formatNumber(stats.usages.length), all: formatNumber(enrolments.length) })}
            />
            <StatTile label={t('course:avgTokensPerStudent')} value={formatNumber(Math.round(stats.average || 0))} unit={t('course:tokensUnit')} />
            <StatTile label={t('course:activeThisWeek')} value={formatNumber(activeThisWeek)} unit={t('course:studentsUnit')} muted={activeThisWeek === 0} />
          </Box>
          <PromptUsageHistogram promptUsages={promptUsages ?? []} activityPeriod={course.activityPeriod} />
        </Box>
      )}

      <StatusAnnouncer message={searching ? shownMessage : ''} />
      <CourseCard
        title={t('course:students')}
        titleId="students-header"
        badge={<CountBadge count={students.length} />}
        action={
          <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1.5, flexWrap: 'wrap' }}>
            {!addStudentOpen && (
              <Box sx={{ flex: '1 1 200px', minWidth: 0, maxWidth: 320 }}>
                <TextField
                  id="students-search"
                  size="small"
                  fullWidth
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  label={t('course:searchStudents')}
                  slotProps={{
                    input: { startAdornment: <SearchIcon fontSize="small" sx={{ color: 'text.secondary', mr: 1 }} /> },
                    inputLabel: { shrink: true },
                  }}
                />
              </Box>
            )}
            {canEditStudents && (
              <BlueButton
                id="toggle-add-student-view"
                startIcon={addStudentOpen ? <CloseIcon /> : <GroupAddIcon />}
                onClick={() => setAddStudentOpen((open) => !open)}
                data-testid="toggle-add-student-view"
              >
                {addStudentOpen ? t('common:close') : t('course:addNewStudent')}
              </BlueButton>
            )}
          </Box>
        }
      >
        {addStudentOpen && canEditStudents ? (
          <EnrolmentActionUserSearch autoFocus courseId={course.courseId as string} actionText={t('course:add')} drawActionComponent={drawStudentAction} />
        ) : (
          <>
            {searching && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
                <Typography variant="body2" color="text.secondary">
                  {shownMessage}
                </Typography>
                <Link
                  component="button"
                  type="button"
                  variant="body2"
                  color="text.primary"
                  fontWeight={600}
                  onClick={clearSearch}
                  aria-describedby="students-header"
                >
                  {t('stats:clearSearch')}
                </Link>
              </Box>
            )}
            {/* A wide table scrolls on its own, and keyboard users can scroll it */}
            <ScrollableRegion label={t('accessibility:scrollableTable')} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px' }}>
              <Table data-testid="students-table" aria-labelledby="students-header">
                <TableHead>
                  <TableRow sx={{ backgroundColor: 'background.subtle', '& th': { whiteSpace: 'nowrap', fontWeight: 600 } }}>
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
                    <TableCell>{t('course:studentNumber')}</TableCell>
                    <TableCell align="right" aria-sort={ariaSort(sortConfig.key === 'weekly', sortConfig.direction)}>
                      <TableSortLabel
                        active={sortConfig.key === 'weekly'}
                        direction={sortConfig.direction}
                        onClick={() => requestSort('weekly')}
                        data-testid="sort-by-usage"
                      >
                        {t('course:thisWeek')}
                      </TableSortLabel>
                    </TableCell>
                    <TableCell align="right" aria-sort={ariaSort(sortConfig.key === 'total', sortConfig.direction)}>
                      <TableSortLabel
                        active={sortConfig.key === 'total'}
                        direction={sortConfig.direction}
                        onClick={() => requestSort('total')}
                        data-testid="sort-by-total-usage"
                      >
                        {t('admin:totalUsage')}
                      </TableSortLabel>
                    </TableCell>
                    {canEditStudents && <TableCell align="center">{t('course:remove')}</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody data-testid="students-table-body">
                  {filteredStudents.map((s) => {
                    const name = `${s.user.last_name ?? ''} ${s.user.first_names ?? ''}`.trim()
                    return (
                      <TableRow key={s.enrolment.id} data-testid={`student-row-${s.user.id}`}>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, fontWeight: 600 }}>
                            <Avatar
                              aria-hidden
                              sx={{ width: 32, height: 32, fontSize: '0.75rem', fontWeight: 600, bgcolor: 'primary.main', color: 'primary.contrastText' }}
                            >
                              {initialsOf(s.user.last_name, s.user.first_names)}
                            </Avatar>
                            {name}
                          </Box>
                        </TableCell>
                        <TableCell data-testid="student-number" sx={{ color: 'text.secondary' }}>
                          {s.user.student_number}
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {isAdmin && tokensEnforced && s.usageId && s.weekly > 0 && (
                            <Tooltip title={t('course:resetWeeklyUsage')} describeChild>
                              <IconButton
                                size="small"
                                onClick={() => handleResetUsage(s.usageId as string)}
                                aria-label={t('accessibility:itemAction', { action: t('course:resetWeeklyUsage'), item: name })}
                                data-testid={`reset-usage-${s.user.id}`}
                                sx={{ mr: 0.5 }}
                              >
                                <RestartAltIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          <span data-testid="student-usage">{formatNumber(s.weekly)}</span>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight={600} data-testid="student-total-usage">
                            {formatNumber(s.total)}
                          </Typography>
                          {s.total > 0 && !!stats?.average && (
                            <Typography variant="caption" color="text.secondary">
                              {t('course:percentOfAverage', { percent: formatNumber(Math.round((s.total / stats.average) * 100)) })}
                            </Typography>
                          )}
                        </TableCell>
                        {canEditStudents && (
                          <TableCell align="right">
                            <Tooltip arrow placement="top" title={t('course:remove')}>
                              <IconButton
                                aria-haspopup="dialog"
                                size="small"
                                onClick={() => requestConfirm({ kind: 'remove', enrolment: s.enrolment })}
                                aria-label={t('accessibility:itemAction', { action: t('course:remove'), item: name })}
                              >
                                <CancelIcon fontSize="small" color="primary" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              {filteredStudents.length === 0 && (
                <Box sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>
                  <Typography variant="body2">{t('course:noStudentsMatch')}</Typography>
                </Box>
              )}
            </ScrollableRegion>
          </>
        )}
      </CourseCard>
    </Box>
  )
}

export default CourseStudents
