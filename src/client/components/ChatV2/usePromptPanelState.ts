import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Prompt } from '../../types'
import { enqueueSnackbar } from '../common/Snackbar'
import { getApiErrorMessage } from '../../util/apiClient'
import { useConfirmDiscardChanges } from '../Prompt/context'
import { usePromptState } from './PromptState'

type Options = {
  initialPreview?: Prompt
  /** Id of the element that gets focus when the previewed or edited prompt goes away (cancelled creation, deletion). */
  fallbackFocusId: string
  /** Called after a prompt has been saved in the editor. */
  onSaved?: (prompt: Prompt) => void
}

/**
 * State of a prompt list's right panel: which prompt is previewed, whether the editor is open and for what, the
 * "view as student" switch and prompt deletion. Shared by the prompt modal and the course view.
 */
export const usePromptPanelState = ({ initialPreview, fallbackFocusId, onSaved }: Options) => {
  const { t } = useTranslation()
  const { activePrompt, handleChangePrompt, deletePromptMutation } = usePromptState()
  const confirmDiscardChanges = useConfirmDiscardChanges()

  const [previewPrompt, setPreviewPrompt] = useState<Prompt | undefined>(initialPreview)
  const [isEditing, setIsEditing] = useState(false)
  // The course a new or edited prompt belongs to, 'general' when none
  const [editCourseId, setEditCourseId] = useState('general')
  const [isPersonal, setIsPersonal] = useState(false)
  // Kept here so that it stays on while previewing other prompts
  const [studentView, setStudentView] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<Prompt | null>(null)
  const focusEditButtonOnDone = useRef(false)

  const focusFallback = () => document.getElementById(fallbackFocusId)?.focus()

  /** True when it is fine to leave the editor: it is not open, it has no changes, or the user discards them. */
  const confirmClose = () => !isEditing || confirmDiscardChanges()

  const onDone = (prompt?: Prompt) => {
    if (prompt) {
      focusEditButtonOnDone.current = true
      onSaved?.(prompt)
    }
    setIsEditing(false)
    setPreviewPrompt(prompt)
    if (!prompt) focusFallback()
  }

  useEffect(() => {
    if (isEditing || !focusEditButtonOnDone.current) return
    focusEditButtonOnDone.current = false
    document.getElementById('edit-prompt-button')?.focus()
  }, [isEditing])

  const handleEdit = (courseId?: string) => {
    setIsEditing(!isEditing)
    setEditCourseId(courseId ?? 'general')
  }

  /** Opens the editor for a new prompt: a course prompt when courseId is given, otherwise a personal one. */
  const handleCreateNew = (courseId?: string) => {
    if (!confirmClose()) return
    if (isEditing) {
      setIsEditing(false)
      return
    }
    setPreviewPrompt(undefined)
    setIsEditing(true)
    setEditCourseId(courseId ?? 'general')
    setIsPersonal(!courseId)
  }

  const showPreview = (prompt: Prompt | undefined) => {
    setIsEditing(false)
    setPreviewPrompt(prompt)
  }

  const handleDelete = (event: React.MouseEvent<HTMLButtonElement>, prompt: Prompt) => {
    event.stopPropagation()
    setDeleteConfirm(prompt)
  }

  const handleDeleteConfirm = async () => {
    if (!deleteConfirm) return
    const prompt = deleteConfirm
    setDeleteConfirm(null)
    try {
      await deletePromptMutation(prompt.id)
      // The open conversation continues without its deleted prompt
      if (activePrompt?.id === prompt.id) handleChangePrompt(undefined)
      enqueueSnackbar(`${t('common:deleted', { name: prompt.name })}`, { variant: 'success' })
      if (previewPrompt?.id === prompt.id) setPreviewPrompt(undefined)
      focusFallback()
    } catch (error) {
      enqueueSnackbar(getApiErrorMessage(error) ?? t('error:unexpected'), { variant: 'error' })
    }
  }

  const handlePublishedChange = (promptId: string, published: boolean) => {
    setPreviewPrompt((prev) => (prev?.id === promptId ? { ...prev, published, publishAt: null } : prev))
  }

  return {
    previewPrompt,
    setPreviewPrompt,
    showPreview,
    isEditing,
    setIsEditing,
    editCourseId,
    isPersonal,
    studentView,
    setStudentView,
    deleteConfirm,
    setDeleteConfirm,
    confirmClose,
    onDone,
    handleEdit,
    handleCreateNew,
    handleDelete,
    handleDeleteConfirm,
    handlePublishedChange,
  }
}
