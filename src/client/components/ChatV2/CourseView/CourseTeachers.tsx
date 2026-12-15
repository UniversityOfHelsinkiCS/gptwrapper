import { useEffect, useRef, useState } from 'react'
import { Avatar, Box, Chip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import PeopleIcon from '@mui/icons-material/People'
import PersonAddIcon from '@mui/icons-material/PersonAdd'
import CloseIcon from '@mui/icons-material/Close'
import { visuallyHidden } from '@mui/utils'
import type { Course, Responsibility, User } from '../../../types'
import apiClient from '../../../util/apiClient'
import { enqueueSnackbar } from '../../common/Snackbar'
import { StatusAnnouncer } from '../../common/accessibility/StatusAnnouncer'
import { ResponsibilityActionUserSearch } from '../../Admin/UserSearch'
import { OutlineButtonBlue } from '../general/Buttons'
import ConfirmDialog from '../general/ConfirmDialog'
import { actionButtonSx, addButtonSx, fullNameOf, initialsOf, memberNameOf } from './members'

type PendingAction = { kind: 'add'; user: User } | { kind: 'remove'; responsibility: Responsibility }

const VISIBLE_TEACHERS = 5

/** The course's teachers. With `canManage` teachers can be added, and those added in Curre removed. */
const CourseTeachers = ({ course, canManage, onChange }: { course: Course; canManage: boolean; onChange?: () => void }) => {
  const { t } = useTranslation()

  const [responsibilities, setResponsibilities] = useState<Responsibility[]>(course.responsibilities ?? [])
  const [addTeacherOpen, setAddTeacherOpen] = useState(false)
  const [showAllTeachers, setShowAllTeachers] = useState(false)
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
      const message = t('accessibility:teacherAdded', { name: fullNameOf(target) })
      setStatusMessage(message)
      enqueueSnackbar(message, { variant: 'success' })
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
      setStatusMessage(t('accessibility:teacherRemoved', { name: memberNameOf(responsibility) }))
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

  return (
    <Box sx={{ mb: 3 }}>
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
            sx={{ ml: 'auto', mr: 1 }}
            startIcon={<PersonAddIcon />}
            onClick={() => setAddTeacherOpen((open) => !open)}
            data-testid="toggle-add-teacher-view"
          >
            {addTeacherOpen ? t('common:close') : t('course:addTeacher')}
          </OutlineButtonBlue>
        )}
      </Box>
      {addTeacherOpen ? (
        <ResponsibilityActionUserSearch autoFocus courseId={course.courseId as string} actionText={t('course:add')} drawActionComponent={drawTeacherAction} />
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', ml: 0.5 }}>
          {canManage && (
            <Box component="span" id="teacher-chip-remove-hint" sx={visuallyHidden}>
              {t('accessibility:removeChip')}
            </Box>
          )}
          {responsibilities
            .slice()
            .sort((a, b) => (a.user.last_name ?? '').localeCompare(b.user.last_name ?? '', 'fi', { sensitivity: 'base' }))
            .slice(0, showAllTeachers ? undefined : VISIBLE_TEACHERS)
            .map((responsibility, index) => {
              const name = `${responsibility.user.last_name ?? ''} ${responsibility.user.first_names?.split(' ')[0] ?? ''}`.trim()
              // Only deletable chips get role="button" and the hint on how to remove them
              const deletable = canManage && Boolean(responsibility.createdByUserId)
              // "Show more" moves focus to the first revealed chip, a plain chip needs tabIndex -1 to take it
              const firstRevealed = index === VISIBLE_TEACHERS
              return (
                <Chip
                  key={responsibility.id}
                  ref={firstRevealed ? firstRevealedTeacherRef : undefined}
                  tabIndex={firstRevealed && !deletable ? -1 : undefined}
                  // Deleting the chip (Backspace/Delete) opens the confirmation dialog
                  aria-haspopup={deletable ? 'dialog' : undefined}
                  sx={{ '& .MuiChip-avatar': { bgcolor: 'primary.main', color: 'primary.contrastText' } }}
                  // The initials repeat the name, so screen readers skip them
                  avatar={<Avatar aria-hidden>{initialsOf(responsibility.user.last_name, responsibility.user.first_names)}</Avatar>}
                  label={name}
                  onDelete={deletable ? () => requestConfirm({ kind: 'remove', responsibility }) : undefined}
                  deleteIcon={<CloseIcon />}
                  variant="outlined"
                  // The name comes from the visible text, so that speech input users can say what they see
                  aria-describedby={deletable ? 'teacher-chip-remove-hint' : undefined}
                />
              )
            })}
          {responsibilities.length > VISIBLE_TEACHERS && (
            <Chip
              variant="outlined"
              color="primary"
              sx={(theme) => theme.applyStyles('dark', { color: theme.palette.toskaDark.contrastText, borderColor: theme.palette.text.secondary })}
              onClick={() => {
                if (!showAllTeachers) focusRevealedTeacher.current = true
                setShowAllTeachers((open) => !open)
              }}
              label={showAllTeachers ? t('course:showLess') : t('course:showMore', { count: responsibilities.length - VISIBLE_TEACHERS })}
              data-testid="toggle-show-all-teachers"
              aria-describedby="teachers-header"
            />
          )}
        </Box>
      )}
    </Box>
  )
}

export default CourseTeachers
