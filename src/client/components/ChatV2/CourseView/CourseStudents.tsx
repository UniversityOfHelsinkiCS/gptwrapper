import { useEffect, useMemo, useState } from 'react'
import { Avatar, Box, IconButton, Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Tooltip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import GroupsIcon from '@mui/icons-material/Groups'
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
import { ariaSort } from '../../../util/accessibility'
import { enqueueSnackbar } from '../../common/Snackbar'
import { StatusAnnouncer } from '../../common/accessibility/StatusAnnouncer'
import { EnrolmentActionUserSearch } from '../../Admin/UserSearch'
import PromptUsageHistogram from '../../Courses/Course/PromptUsageHistogram'
import { BlueButton, OutlineButtonBlue } from '../general/Buttons'
import ConfirmDialog from '../general/ConfirmDialog'
import { isCustomChatInstance } from '../util'
import { actionButtonSx, addButtonSx, fullNameOf, initialsOf, memberNameOf } from './members'

type PendingAction = { kind: 'add'; user: User } | { kind: 'remove'; enrolment: Enrolment }

type SortKey = 'last_name' | 'weekly' | 'total'
type SortConfig = { key: SortKey; direction: 'asc' | 'desc' }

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

/**
 * Usage statistics and the students of a course, for its teachers. Admins can also reset a student's weekly usage, and
 * add and remove students of a custom course.
 */
const CourseStudents = ({ course, isAdmin }: { course: Course; isAdmin: boolean }) => {
  const { t } = useTranslation()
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
  const [statusMessage, setStatusMessage] = useState('')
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

  const requestSort = (key: SortKey) => {
    setSortConfig((prev) => ({ key, direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc' }))
  }

  const handleAdd = async (target: User): Promise<boolean> => {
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

  const handleRemove = async (enrolment: Enrolment) => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/enrolments/remove`, { username: enrolment.user.username })
      if (result.status !== 200) throw new Error()
      setEnrolments((prev) => prev.filter((e) => e.id !== enrolment.id))
      setStatusMessage(t('accessibility:studentRemoved', { name: memberNameOf(enrolment) }))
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
      <StatusAnnouncer message={statusMessage} />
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
            id="students-search"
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

        {canEditStudents && (
          <BlueButton
            id="toggle-add-student-view"
            startIcon={<GroupAddIcon />}
            onClick={() => setAddStudentOpen((open) => !open)}
            data-testid="toggle-add-student-view"
            sx={{ ml: 'auto', mr: 1 }}
          >
            {addStudentOpen ? t('common:close') : t('course:addNewStudent')}
          </BlueButton>
        )}
      </Box>

      {addStudentOpen && canEditStudents ? (
        <EnrolmentActionUserSearch autoFocus courseId={course.courseId as string} actionText={t('course:add')} drawActionComponent={drawStudentAction} />
      ) : (
        <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '8px', overflow: 'auto' }}>
          <Table size="small" data-testid="students-table" aria-labelledby="students-header">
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
                {canEditStudents && <TableCell align="center">{t('course:remove')}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody data-testid="students-table-body">
              {filteredStudents.map((s, idx) => {
                const name = `${s.user.last_name ?? ''} ${s.user.first_names ?? ''}`.trim()
                return (
                  <TableRow key={s.enrolment.id} data-testid={`student-row-${s.user.id}`}>
                    <TableCell sx={{ color: 'text.secondary' }}>{idx + 1}</TableCell>
                    <TableCell data-testid="student-number">{s.user.student_number}</TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Avatar sx={{ width: 26, height: 26, fontSize: 12, bgcolor: 'primary.main', color: 'primary.contrastText' }}>
                          {initialsOf(s.user.last_name, s.user.first_names)}
                        </Avatar>
                        {name}
                      </Box>
                    </TableCell>
                    <TableCell align="center" data-testid="student-usage">
                      {s.weekly}
                    </TableCell>
                    <TableCell align="right" data-testid="student-total-usage">
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                        <Box sx={{ minWidth: 40, textAlign: 'center' }}>{s.total}</Box>
                        <Box sx={{ width: 40, ml: 1 }}>
                          {isAdmin && tokensEnforced && s.usageId && s.weekly > 0 && (
                            <Tooltip title={t('course:resetWeeklyUsage')}>
                              <IconButton
                                size="small"
                                onClick={() => handleResetUsage(s.usageId as string)}
                                aria-label={t('accessibility:itemAction', { action: t('course:resetWeeklyUsage'), item: name })}
                                data-testid={`reset-usage-${s.user.id}`}
                              >
                                <RestartAltIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </Box>
                      </Box>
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
        </Box>
      )}
    </Box>
  )
}

export default CourseStudents
