import { useEffect, useRef, useState } from 'react'
import { Avatar, Box, IconButton, Tooltip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined'
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined'
import PersonAddIcon from '@mui/icons-material/PersonAdd'
import CloseIcon from '@mui/icons-material/Close'
import type { Course, Responsibility, User } from '../../../types'
import apiClient from '../../../util/apiClient'
import { enqueueSnackbar } from '../../common/Snackbar'
import { ResponsibilityActionUserSearch } from '../../Admin/UserSearch'
import { OutlineButtonBlue, TextButton } from '../general/Buttons'
import ConfirmDialog from '../general/ConfirmDialog'
import CourseCard, { CountBadge } from './CourseCard'
import { actionButtonSx, addButtonSx, fullNameOf, initialsOf, memberNameOf } from './members'

type PendingAction = { kind: 'add'; user: User } | { kind: 'remove'; responsibility: Responsibility }

const VISIBLE_TEACHERS = 5

/** The course's teachers. With `canManage` teachers can be added, and those added in Curre removed. */
const CourseTeachers = ({ course, canManage, onChange }: { course: Course; canManage: boolean; onChange?: () => void }) => {
  const { t } = useTranslation()

  const [responsibilities, setResponsibilities] = useState<Responsibility[]>(course.responsibilities ?? [])
  const [addTeacherOpen, setAddTeacherOpen] = useState(false)
  const [showAllTeachers, setShowAllTeachers] = useState(false)
  // kept after the dialog closes so that its texts do not change during the closing animation
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // user whose addition or removal is in progress, its action buttons are disabled meanwhile
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  // the first teacher revealed by "Show more" gets focus (WCAG 2.4.3)
  const firstRevealedTeacherRef = useRef<HTMLLIElement>(null)
  const focusRevealedTeacher = useRef(false)

  useEffect(() => {
    if (course.responsibilities) setResponsibilities(course.responsibilities)
  }, [course.responsibilities])

  useEffect(() => {
    if (showAllTeachers && focusRevealedTeacher.current) {
      focusRevealedTeacher.current = false
      firstRevealedTeacherRef.current?.focus()
    }
  }, [showAllTeachers])

  const handleAdd = async (target: User): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/responsibilities/assign`, { username: target.username })
      if (result.status !== 200) throw new Error()
      setResponsibilities((prev) => [...prev, result.data])
      enqueueSnackbar(t('accessibility:teacherAdded', { name: fullNameOf(target) }), { variant: 'success' })
      setAddTeacherOpen(false)
      onChange?.()
      return true
    } catch {
      enqueueSnackbar(t('course:addTeacherFailed'), { variant: 'error' })
      return false
    }
  }

  const handleRemove = async (responsibility: Responsibility): Promise<boolean> => {
    try {
      const result = await apiClient.post(`/courses/${course.courseId}/responsibilities/remove`, { username: responsibility.user?.username })
      if (result.status !== 200) throw new Error()
      setResponsibilities((prev) => prev.filter((r) => r.id !== responsibility.id))
      enqueueSnackbar(t('accessibility:teacherRemoved', { name: memberNameOf(responsibility) }), { variant: 'success' })
      onChange?.()
      return true
    } catch {
      enqueueSnackbar(t('course:removeTeacherFailed'), { variant: 'error' })
      return false
    }
  }

  const requestConfirm = (action: PendingAction) => {
    setPendingAction(action)
    setConfirmOpen(true)
  }

  const handleConfirm = async () => {
    if (!pendingAction) return
    setConfirmOpen(false)
    setBusyUserId(pendingAction.kind === 'add' ? pendingAction.user.id : pendingAction.responsibility.user.id)
    try {
      const done = pendingAction.kind === 'add' ? await handleAdd(pendingAction.user) : await handleRemove(pendingAction.responsibility)
      if (done) document.getElementById('toggle-add-teacher-view')?.focus()
    } finally {
      setBusyUserId(null)
    }
  }

  const drawTeacherAction = (target: User) => {
    const existing = responsibilities.find((r) => r.user.id === target.id)
    return (
      <OutlineButtonBlue
        disabled={busyUserId === target.id}
        onClick={() => requestConfirm(existing ? { kind: 'remove', responsibility: existing } : { kind: 'add', user: target })}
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
          title: t('course:confirmAddTeacherTitle'),
          message: t('course:confirmAddTeacher', { name: fullNameOf(pendingAction.user) }),
          confirmText: t('course:add'),
        }
      : pendingAction?.kind === 'remove'
        ? { title: t('course:confirmRemoval'), message: t('course:confirmRemoveTeacher', { name: memberNameOf(pendingAction.responsibility) }) }
        : { title: '', message: '' }

  const visibleTeachers = responsibilities
    .slice()
    .sort((a, b) => (a.user.last_name ?? '').localeCompare(b.user.last_name ?? '', 'fi', { sensitivity: 'base' }))
    .slice(0, showAllTeachers ? undefined : VISIBLE_TEACHERS)

  return (
    <>
      <ConfirmDialog
        open={confirmOpen}
        title={confirmTexts.title}
        message={confirmTexts.message}
        confirmText={confirmTexts.confirmText}
        confirmColor={confirmTexts.confirmText ? 'primary' : 'error'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
      />
      <CourseCard
        icon={<PeopleOutlinedIcon color="primary" aria-hidden />}
        title={t('course:teachers')}
        titleId="teachers-header"
        badge={<CountBadge count={responsibilities.length} />}
        action={
          canManage && (
            <OutlineButtonBlue
              id="toggle-add-teacher-view"
              startIcon={addTeacherOpen ? <CloseIcon /> : <PersonAddIcon />}
              onClick={() => setAddTeacherOpen((open) => !open)}
              data-testid="toggle-add-teacher-view"
            >
              {addTeacherOpen ? t('common:close') : t('course:addTeacher')}
            </OutlineButtonBlue>
          )
        }
      >
        {addTeacherOpen ? (
          <ResponsibilityActionUserSearch autoFocus courseId={course.courseId as string} actionText={t('course:add')} drawActionComponent={drawTeacherAction} />
        ) : (
          <>
            {visibleTeachers.length > 0 && (
              <Box
                component="ul"
                aria-labelledby="teachers-header"
                sx={{ listStyle: 'none', m: 0, p: 0, border: '1px solid', borderColor: 'divider', borderRadius: '12px' }}
              >
                {visibleTeachers.map((responsibility, index) => {
                  const name = `${responsibility.user.last_name ?? ''} ${responsibility.user.first_names?.split(' ')[0] ?? ''}`.trim()
                  const firstRevealed = index === VISIBLE_TEACHERS
                  return (
                    <Box
                      component="li"
                      key={responsibility.id}
                      ref={firstRevealed ? firstRevealedTeacherRef : undefined}
                      tabIndex={firstRevealed ? -1 : undefined}
                      sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, '& + &': { borderTop: '1px solid', borderColor: 'divider' } }}
                    >
                      {/* The initials repeat the name, so screen readers skip them */}
                      <Avatar
                        aria-hidden
                        sx={{ width: 36, height: 36, fontSize: '0.8125rem', fontWeight: 600, bgcolor: 'primary.main', color: 'primary.contrastText' }}
                      >
                        {initialsOf(responsibility.user.last_name, responsibility.user.first_names)}
                      </Avatar>
                      <Typography variant="body1" fontWeight={600} sx={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>
                        {name}
                      </Typography>
                      {/* Teachers from Sisu cannot be removed here */}
                      {canManage && responsibility.createdByUserId && (
                        <Tooltip title={t('course:remove')} describeChild>
                          <IconButton
                            aria-label={t('accessibility:itemAction', { action: t('course:remove'), item: name })}
                            aria-haspopup="dialog"
                            disabled={busyUserId === responsibility.user.id}
                            onClick={() => requestConfirm({ kind: 'remove', responsibility })}
                          >
                            <DeleteOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Box>
                  )
                })}
              </Box>
            )}
            {responsibilities.length > VISIBLE_TEACHERS && (
              <TextButton
                onClick={() => {
                  if (!showAllTeachers) focusRevealedTeacher.current = true
                  setShowAllTeachers((open) => !open)
                }}
                sx={{ mt: 1 }}
                data-testid="toggle-show-all-teachers"
                aria-describedby="teachers-header"
              >
                {showAllTeachers ? t('course:showLess') : t('course:showMore', { count: responsibilities.length - VISIBLE_TEACHERS })}
              </TextButton>
            )}
          </>
        )}
      </CourseCard>
    </>
  )
}

export default CourseTeachers
