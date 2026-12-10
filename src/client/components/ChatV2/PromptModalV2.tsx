import {
  Box,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Typography,
  Paper,
  IconButton,
  ListItemIcon,
  Tooltip,
  Switch,
  Popover,
  FormControlLabel,
} from '@mui/material'
import { enqueueSnackbar } from '../common/Snackbar'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import useCurrentUser from '../../hooks/useCurrentUser'
import type { Course, Prompt as PromptType } from '../../types'
import { PromptEditorV2 } from '../Prompt/PromptEditorV2'
import { usePromptState } from './PromptState'
import { useMediaQuery, useTheme } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { BlueButton, OutlineButtonBlue } from './general/Buttons.tsx'
import ConfirmDialog from './general/ConfirmDialog'
import { usePromptEditorState } from '../Prompt/context.tsx'
import AddIcon from '@mui/icons-material/Add'
import { isPromptDraft, isPromptScheduled } from '@shared/prompt'
import PersonIcon from '@mui/icons-material/Person'
import FilterListIcon from '@mui/icons-material/FilterList'
import CloseIcon from '@mui/icons-material/Close'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import ScheduleIcon from '@mui/icons-material/Schedule'
import PromptPreview from './PromptPreview.tsx'
import CoursePrompts from './CoursePrompts.tsx'
import CoursePreview from './CoursePreview.tsx'
import ChevronRight from '@mui/icons-material/ChevronRight'
import ExpandMore from '@mui/icons-material/ExpandMore'
import useUserCourses, { type CoursesViewCourse } from '../../hooks/useUserCourses'
import useLocalStorageState from '../../hooks/useLocalStorageState'
import { canManageCourse, formatPublishAt, getGroupedCourses, isCustomChatInstance } from './util'
import AccountBalanceIcon from '@mui/icons-material/AccountBalance'
import UniversityPromptGallery from './UniversityPromptGallery.tsx'
import { focusIndicatorStyle, switchFocusIndicatorStyle } from '../../util/accessibility'
import { StatusAnnouncer } from '../common/accessibility/StatusAnnouncer.tsx'
import { getApiErrorMessage } from '../../util/apiClient'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer.ts'
import { requestFocusAfterNavigate } from '../../util/accessibility'
import safeLocalStorage from '../../util/safeLocalStorage'

const SECTION_LABEL_SX = {
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.1em',
  color: 'text.secondary',
  lineHeight: 1.6,
} as const

type PromptListItemProps = {
  prompt: PromptType
  previewPromptId?: string
  activePromptId?: string
  onPreview: (prompt: PromptType) => void
  onSelect: (prompt: PromptType) => void
  confirmClose: () => boolean
  choosePromptLabel: string
  activeLabel?: string
}

export const PromptListItem = ({
  prompt,
  previewPromptId,
  activePromptId,
  onPreview,
  onSelect,
  confirmClose,
  choosePromptLabel,
  activeLabel,
}: PromptListItemProps) => {
  const { t } = useTranslation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const scheduledLabel = isPromptScheduled(prompt) && prompt.publishAt ? t('prompt:scheduledAt', { date: formatPublishAt(prompt.publishAt) }) : null
  const draftLabel = scheduledLabel ?? t('uniPrompts:draft')
  return (
    <Box
      component="li"
      sx={{
        position: 'relative',
        listStyle: 'none',
        borderRadius: '8px',
        mb: 0.5,
        height: '50px',
        minHeight: '50px',

        '& .change-prompt-button': {
          opacity: 0,
          transform: 'translateY(-50%) translateX(4px)',
          pointerEvents: 'none',
          transition: 'opacity 180ms ease, transform 180ms ease',
        },

        '&:hover .change-prompt-button': {
          opacity: prompt.id !== activePromptId ? 1 : 0,
          transform: 'translateY(-50%) translateX(0)',
          pointerEvents: 'auto',
        },

        '& .change-prompt-button:focus-visible': {
          opacity: prompt.id !== activePromptId ? 1 : 0,
          transform: 'translateY(-50%) translateX(0)',
          pointerEvents: 'auto',
        },

        '&:hover .prompt-list-item__button, &:focus-within .prompt-list-item__button': {
          paddingRight: '6rem',
        },
      }}
    >
      <ListItemButton
        className={prompt.id !== activePromptId ? 'prompt-list-item__button' : undefined}
        selected={previewPromptId === prompt.id}
        aria-pressed={previewPromptId === prompt.id}
        aria-label={[
          t('common:prompt'),
          prompt.name,
          isPromptDraft(prompt) && draftLabel,
          prompt.id === activePromptId && t('common:selected'),
          t('common:preview'),
        ]
          .filter(Boolean)
          .join(', ')}
        onClick={() => {
          if (!confirmClose()) return
          onPreview(prompt)
        }}
        sx={{
          height: '100%',
          borderRadius: '8px',
          pr: prompt.id === activePromptId ? '2.5rem' : undefined,
          ...focusIndicatorStyle(),
        }}
        data-testid={`prompt-row-${prompt.name}`}
      >
        {isPromptDraft(prompt) &&
          (scheduledLabel ? (
            <Tooltip title={scheduledLabel}>
              <ScheduleIcon fontSize="small" aria-hidden sx={{ mr: 1, flexShrink: 0, color: 'info.main' }} data-testid={`prompt-scheduled-${prompt.name}`} />
            </Tooltip>
          ) : (
            <Tooltip title={t('uniPrompts:draft')}>
              <EditNoteOutlinedIcon
                fontSize="small"
                aria-hidden
                sx={{ mr: 1, flexShrink: 0, color: 'error.main' }}
                data-testid={`prompt-draft-${prompt.name}`}
              />
            </Tooltip>
          ))}
        <ListItemText className="prompt-list-item__text" primary={prompt.name} slotProps={{ primary: { noWrap: true } }} sx={{ minWidth: 0 }} />
        {prompt.id === activePromptId && (
          <Tooltip title={activeLabel ?? ''}>
            <CheckCircleOutlineIcon
              fontSize="small"
              sx={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'primary.main' }}
            />
          </Tooltip>
        )}
      </ListItemButton>

      {prompt.id !== activePromptId && (
        <BlueButton
          size="small"
          aria-label={t('accessibility:choosePrompt', { name: prompt.name })}
          variant="contained"
          data-testid={`change-to-prompt-${prompt.name}`}
          className="change-prompt-button"
          onClick={(e) => {
            e.stopPropagation()
            if (!confirmClose()) return
            if (!isMobile) requestFocusAfterNavigate('chat-input')
            onSelect(prompt)
          }}
          sx={{
            position: 'absolute',
            right: 8,
            top: '50%',
            whiteSpace: 'nowrap',

            '&:focus-visible': {
              opacity: 1,
            },
          }}
        >
          {choosePromptLabel}
        </BlueButton>
      )}
    </Box>
  )
}

const PromptModalV2 = () => {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const { activePrompt, selectPrompt, handleChangePrompt, myPrompts, deletePromptMutation } = usePromptState()
  const location = useLocation()
  const { t } = useTranslation()
  const [deleteConfirm, setDeleteConfirm] = useState<PromptType | null>(null)
  const { user } = useCurrentUser()
  // When opened from elsewhere (e.g. RAG index view), preview the given prompt instead of the active one
  const initialPreviewPromptId = (location.state as { previewPromptId?: string } | null)?.previewPromptId
  const { data: initialPreviewPrompt } = useQuery<PromptType>({
    queryKey: [`/prompts/${initialPreviewPromptId}`],
    enabled: Boolean(initialPreviewPromptId),
  })
  // The university prompt gallery is admin-only for now
  const canSeeUniversityPrompts = Boolean(user?.isAdmin)
  const opensOnGallery =
    canSeeUniversityPrompts &&
    (initialPreviewPromptId
      ? initialPreviewPrompt?.type === 'UNIVERSITY'
      : !activePrompt || activePrompt.type === 'UNIVERSITY' || activePrompt.type === 'TEMPLATE')
  const [previewPrompt, setPreviewPrompt] = useState<PromptType | undefined>(isMobile || opensOnGallery || initialPreviewPromptId ? undefined : activePrompt)
  const [previewCourse, setPreviewCourse] = useState<Course | undefined>(undefined)
  const [isEditing, setIsEditing] = useState(false)
  // Kept here so it stays on while previewing other prompts
  const [studentView, setStudentView] = useState(false)
  const focusEditButtonOnDone = useRef(false)
  const [showMyPrompts, setShowMyPrompts] = useState(myPrompts.some((p) => p.id === previewPrompt?.id) || false)

  const { hasChanges, setHasChanges, cacheKey, setCacheKey } = usePromptEditorState()

  const { courses, isLoading, refetch } = useUserCourses()
  const { curreEnabled, curreDisabled, ended } = getGroupedCourses(courses)

  const [showInactive, setShowInactive] = useLocalStorageState('promptFilter.showInactive', true)
  const [showEnded, setShowEnded] = useLocalStorageState('promptFilter.showEnded', false)
  const [showActivityPeriod, setShowActivityPeriod] = useLocalStorageState('promptFilter.showCourseActivityPeriod', false)
  const [filterAnchor, setFilterAnchor] = useState<HTMLButtonElement | null>(null)

  const allCourses = [...curreEnabled, ...curreDisabled, ...ended]
  const visibleCourses = [...curreEnabled, ...(showInactive ? curreDisabled : []), ...(showEnded ? ended : [])]

  const sisuCourses = visibleCourses.filter((course) => !isCustomChatInstance(course))
  const customCourses = visibleCourses.filter((course) => isCustomChatInstance(course))

  const copyTargets = allCourses.filter(canManageCourse)
  const [expandTarget, setExpandTarget] = useState<{ courseId: string; nonce: number } | null>(null)

  const handleCopied = (course?: CoursesViewCourse) => {
    const destinationId = course?.courseId ?? course?.id
    if (!destinationId) return

    setExpandTarget((previous) => ({ courseId: destinationId, nonce: (previous?.nonce ?? 0) + 1 }))
  }

  const [isPersonal, setIsPersonal] = useState<boolean>(false)
  const [courseId, setCourseId] = useState<string>('general')

  const [showUniversityPrompts, setShowUniversityPrompts] = useState(!isMobile && opensOnGallery)

  useEffect(() => {
    if (!initialPreviewPrompt) return
    if (opensOnGallery) {
      setShowUniversityPrompts(!isMobile)
      setPreviewPrompt(undefined)
      return
    }
    setShowUniversityPrompts(false)
    setPreviewPrompt(initialPreviewPrompt)
    if (myPrompts.some((p) => p.id === initialPreviewPrompt.id)) setShowMyPrompts(true)
  }, [initialPreviewPrompt])

  const showPromptPreview = (prompt: PromptType | undefined) => {
    setShowUniversityPrompts(false)
    setPreviewPrompt(prompt)
  }

  const showCoursePreview = (course: Course | undefined) => {
    setShowUniversityPrompts(false)
    setPreviewCourse(course)
  }

  const openUniversityPrompts = () => {
    if (!canSeeUniversityPrompts) return
    if (!confirmClose()) return
    setShowUniversityPrompts(true)
    setPreviewPrompt(undefined)
    setPreviewCourse(undefined)
    setIsEditing(false)
  }

  const onDone = (prompt?: PromptType) => {
    if (prompt) {
      focusEditButtonOnDone.current = true
      // An admin may have started from the university prompt gallery; show the saved prompt instead
      setShowUniversityPrompts(false)
    }
    setIsEditing(false)
    setPreviewPrompt(prompt)
    if (!prompt) {
      const target = document.getElementById('close-template-modal')
      if (target) target.focus()
    }
  }

  useEffect(() => {
    if (isEditing || !focusEditButtonOnDone.current) return
    focusEditButtonOnDone.current = false
    document.getElementById('edit-prompt-button')?.focus()
  }, [isEditing])

  const handleDelete = (event: React.MouseEvent<HTMLButtonElement>, prompt: PromptType) => {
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
      const target = document.getElementById('close-template-modal')
      if (target) target.focus()
    } catch (error) {
      enqueueSnackbar(getApiErrorMessage(error) ?? t('error:unexpected'), { variant: 'error' })
    }
  }

  const handlePublishedChange = (promptId: string, published: boolean) => {
    setPreviewPrompt((prev) => (prev?.id === promptId ? { ...prev, published, publishAt: null } : prev))
  }

  const handleEdit = (courseId?: string) => {
    setIsEditing(!isEditing)
    setCourseId(courseId ?? 'general')
  }

  const handleCreateNew = (courseId?: string) => {
    if (!confirmClose()) return
    if (isEditing) {
      setIsEditing(false)
      return
    }
    setPreviewPrompt(undefined)
    setIsEditing(true)
    setCourseId(courseId ?? 'general')
    if (!courseId) {
      setIsPersonal(true)
    } else {
      setIsPersonal(false)
    }
  }

  const handleMobileBackToPromptList = () => {
    setPreviewPrompt(undefined)
    setPreviewCourse(undefined)
    setShowUniversityPrompts(false)
  }

  const handleSelectUniversityPrompt = (prompt: PromptType) => {
    if (!confirmClose()) return
    announceToScreenReader(t('accessibility:promptInUse', { prompt: prompt.name }))
    selectPrompt(prompt, { courseId: 'general' })
  }

  const confirmClose = () => {
    if (!hasChanges || !isEditing) return true

    const shouldClose = window.confirm(t('prompt:unSavedChanges'))

    if (!shouldClose) return false

    setHasChanges(false)
    safeLocalStorage.removeItem(cacheKey)
    setCacheKey('')
    return true
  }

  // Teachers can preview a course prompt as an enrolled student sees it. Not offered on mobile.
  const previewPromptCourse = allCourses.find((course) => course.id === previewPrompt?.chatInstanceId)
  const canViewAsStudent = !isMobile && previewPrompt?.type === 'CHAT_INSTANCE' && Boolean(user?.isAdmin || canManageCourse(previewPromptCourse))

  const sortedMyPrompts = myPrompts.sort((a, b) => a.name.localeCompare(b.name, 'fi', { sensitivity: 'base', numeric: true }))

  if (!user || isLoading) return null

  const renderCourseList = (courses: CoursesViewCourse[]) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {courses.map((course) => (
        <Box key={course.id}>
          <CoursePrompts
            course={course}
            previewPrompt={previewPrompt}
            confirmClose={confirmClose}
            setPreviewPrompt={showPromptPreview}
            setIsEditing={setIsEditing}
            setPreviewCourse={showCoursePreview}
            previewCourse={previewCourse}
            handleCreateNew={handleCreateNew}
            expandTarget={expandTarget}
            showActivityPeriod={showActivityPeriod}
          />
        </Box>
      ))}
    </Box>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <StatusAnnouncer
        message={isEditing ? t('accessibility:formOpened', { form: previewPrompt ? t('accessibility:editPromptForm') : t('settings:saveNewPrompt') }) : ''}
      />
      <Box sx={{ display: 'flex', gap: 2, flex: 1, minHeight: 0 }}>
        {/* Left panel - course and prompt list */}
        <Box
          sx={{
            display: !isMobile || (!previewPrompt && !previewCourse && !isEditing && !showUniversityPrompts) ? 'flex' : 'none',
            width: !isMobile ? { sm: 240, md: 300, lg: 350 } : '90vw',
            flexDirection: 'column',
          }}
        >
          <Box sx={{ overflowY: 'auto', mt: 2, position: 'relative' }} role="region" aria-label={t('common:prompts')}>
            {/* University prompts — opens the gallery in the right panel. Admin only for now. */}
            {canSeeUniversityPrompts && (
              <Box>
                <ListItemButton
                  selected={showUniversityPrompts}
                  onClick={openUniversityPrompts}
                  sx={{ px: 1, borderRadius: 1, mb: 0.5, ...focusIndicatorStyle() }}
                  data-testid="university-prompts-open"
                  aria-pressed={showUniversityPrompts}
                >
                  <ListItemIcon sx={{ minWidth: 40 }}>
                    <AccountBalanceIcon color="primary" />
                  </ListItemIcon>
                  <ListItemText primary={t('uniPrompts:galleryNav')} slotProps={{ primary: { variant: 'subtitle1', component: 'span', fontWeight: 600 } }} />
                </ListItemButton>
                <StatusAnnouncer message={showUniversityPrompts ? t('accessibility:previewOpened', { name: t('uniPrompts:title') }) : ''} />
              </Box>
            )}

            {/* My prompts header row */}
            <Box sx={{ display: 'flex', alignItems: 'center', borderRadius: 1, '&:hover': { backgroundColor: 'action.hover' } }}>
              <ListItemButton
                onClick={() => setShowMyPrompts((open) => !open)}
                sx={{
                  px: 1,
                  borderRadius: 1,
                  flex: 1,
                  minWidth: 0,
                  '&:hover': { backgroundColor: 'transparent' },
                  ...focusIndicatorStyle(),
                }}
                data-testid="my-prompts-open"
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <PersonIcon color="primary" />
                </ListItemIcon>
                <ListItemText
                  primary={t('settings:myPrompts')}
                  slotProps={{ primary: { id: 'my-prompts-heading', variant: 'subtitle1', component: 'span', fontWeight: 600 } }}
                />
              </ListItemButton>
              <StatusAnnouncer message={showMyPrompts ? t('accessibility:promptListOpened', { name: t('settings:myPrompts') }) : ''} />

              {/* Add new personal prompt */}
              <Tooltip title={t('settings:saveNewPrompt')}>
                <IconButton
                  aria-label={t('accessibility:saveMyPrompt')}
                  onClick={() => handleCreateNew()}
                  data-testid="create-personal-prompt-button"
                  sx={{
                    color: 'primary.main',
                    ...focusIndicatorStyle(),
                  }}
                >
                  <AddIcon />
                </IconButton>
              </Tooltip>

              {/* Expand/collapse my prompts list */}
              <IconButton
                aria-label={t('accessibility:toggleMyPrompts')}
                onClick={() => setShowMyPrompts((open) => !open)}
                data-testid="my-prompts-toggle"
                aria-expanded={showMyPrompts}
                sx={{
                  color: 'text.secondary',
                  ...focusIndicatorStyle(),
                }}
              >
                {showMyPrompts ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
              </IconButton>
            </Box>
            {/* My prompts list */}
            {showMyPrompts && sortedMyPrompts.length > 0 ? (
              <List sx={{ py: 0, ml: 4 }} aria-labelledby="my-prompts-heading">
                {sortedMyPrompts.map((p) => (
                  <PromptListItem
                    key={p.id}
                    prompt={p}
                    previewPromptId={previewPrompt?.id}
                    activePromptId={activePrompt?.id}
                    confirmClose={confirmClose}
                    choosePromptLabel={t('settings:choosePrompt')}
                    activeLabel={t('settings:promptInUse')}
                    onPreview={(selectedPrompt) => {
                      showPromptPreview(selectedPrompt)
                      setIsEditing(false)
                      setPreviewCourse(undefined)
                    }}
                    onSelect={(prompt) => {
                      if (!confirmClose()) return
                      announceToScreenReader(t('accessibility:promptInUse', { prompt: prompt.name }))
                      selectPrompt(prompt, { courseId: 'general' })
                    }}
                  />
                ))}
              </List>
            ) : showMyPrompts && !sortedMyPrompts.length ? (
              <Box sx={{ ml: 6, mt: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  {t('settings:noPrompts')}
                </Typography>
              </Box>
            ) : null}

            {/* Courses section */}
            {allCourses.length > 0 && (
              <Box>
                <Divider sx={{ my: 1 }} />
                {/* Courses header with filter */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, pt: 1.5, pb: 0.5 }}>
                  <Typography variant="overline" sx={SECTION_LABEL_SX}>
                    {t('settings:courses')}
                  </Typography>
                  <Tooltip title={t('settings:filterCourses')}>
                    <IconButton
                      size="small"
                      onClick={(e) => setFilterAnchor(e.currentTarget)}
                      aria-expanded={Boolean(filterAnchor)}
                      data-testid="course-filter-button"
                      sx={{ color: filterAnchor ? 'primary.main' : 'text.secondary' }}
                    >
                      <FilterListIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Box>
                {/* Course filter popover */}
                <Popover
                  open={Boolean(filterAnchor)}
                  anchorEl={filterAnchor}
                  onClose={() => setFilterAnchor(null)}
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                  transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                  slotProps={{
                    paper: {
                      role: 'group',
                      'aria-labelledby': 'course-filter-title',
                    },
                  }}
                >
                  <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', minWidth: 260, mb: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Typography
                        id="course-filter-title"
                        component="span"
                        sx={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, letterSpacing: '0.1em', color: 'text.secondary' }}
                      >
                        {t('settings:filterCourses')}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => setFilterAnchor(null)}
                        aria-label={t('common:close')}
                        aria-describedby="course-filter-title"
                        data-testid="course-filter-close"
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Box>
                    {(user?.isAdmin || user?.isEmployee) && (
                      <>
                        <FormControlLabel
                          control={<Switch checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} data-testid="filter-show-inactive" />}
                          label={t('settings:showInactiveCourses')}
                          labelPlacement="start"
                          sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
                        />
                        <FormControlLabel
                          control={<Switch checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} data-testid="filter-show-ended" />}
                          label={t('settings:showEndedCourses')}
                          labelPlacement="start"
                          sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
                        />
                      </>
                    )}
                    <FormControlLabel
                      control={
                        <Switch
                          checked={showActivityPeriod}
                          onChange={(e) => setShowActivityPeriod(e.target.checked)}
                          data-testid="filter-show-activity-period"
                        />
                      }
                      label={t('settings:showActivityPeriod')}
                      labelPlacement="start"
                      sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
                    />
                  </Box>
                </Popover>
                {/* Course prompts list */}
                {renderCourseList(sisuCourses)}

                {customCourses.length > 0 && (
                  <Box>
                    <Divider sx={{ my: 1 }} />
                    <Box sx={{ px: 1, pt: 1.5, pb: 0.5 }}>
                      <Typography variant="overline" sx={SECTION_LABEL_SX}>
                        {t('settings:workspace')}
                      </Typography>
                    </Box>
                    {renderCourseList(customCourses)}
                  </Box>
                )}
              </Box>
            )}
          </Box>
        </Box>
        <Divider sx={{ display: isMobile ? 'none' : 'flex' }} orientation="vertical" flexItem />
        {/* Right panel - preview */}
        {!isEditing && (
          <Box
            sx={{
              display: !isMobile || previewPrompt || previewCourse || showUniversityPrompts ? 'flex' : 'none',
              maxWidth: !isMobile ? '100%' : '90vw',
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{ display: 'flex', flexDirection: 'column', width: '100%', flex: 1, minWidth: 0, minHeight: 0, mt: 2, ml: 0.6, mr: 0.5 }}
              role="region"
              aria-label={t('accessibility:preview')}
            >
              {showUniversityPrompts && canSeeUniversityPrompts ? (
                <UniversityPromptGallery onSelect={handleSelectUniversityPrompt} copyTargets={copyTargets} onCopied={handleCopied} />
              ) : previewPrompt ? (
                <PromptPreview
                  prompt={previewPrompt}
                  handleEdit={handleEdit}
                  handleDelete={handleDelete}
                  courses={allCourses}
                  copyTargets={copyTargets}
                  onCopied={handleCopied}
                  onPublishedChange={handlePublishedChange}
                  viewAsStudent={studentView && canViewAsStudent}
                />
              ) : previewCourse ? (
                <CoursePreview course={previewCourse} refetchCourses={refetch} />
              ) : (
                <Box sx={{ display: 'flex', justifyContent: 'center', height: '100%', color: 'text.secondary' }}>
                  <Typography>{t('settings:noPrompt')}</Typography>
                </Box>
              )}
              {/* Preview action buttons */}
              <Box sx={{ mb: 1, pt: 2, display: 'flex', justifyContent: isMobile ? 'space-between' : 'flex-end' }}>
                {isMobile && (previewPrompt || previewCourse || showUniversityPrompts) && (
                  <OutlineButtonBlue onClick={() => handleMobileBackToPromptList()}>
                    <ArrowBackIcon />
                    {t('prompt:backToPromptList')}
                  </OutlineButtonBlue>
                )}
                {canViewAsStudent && (
                  <FormControlLabel
                    control={<Switch checked={studentView} onChange={(e) => setStudentView(e.target.checked)} data-testid="student-view-toggle" />}
                    label={t('prompt:viewAsStudent')}
                    sx={{ ml: 0, mr: 'auto', ...switchFocusIndicatorStyle }}
                  />
                )}
                {previewPrompt && (
                  <BlueButton
                    sx={{ mr: 1 }}
                    data-testid="change-to-prompt-button"
                    variant="contained"
                    onClick={() => {
                      if (!confirmClose()) return
                      const course = allCourses?.find((c) => c.id === previewPrompt.chatInstanceId)
                      announceToScreenReader(t('accessibility:promptInUse', { prompt: previewPrompt.name }))
                      // A course prompt in its course's chat, others in the general chat
                      selectPrompt(previewPrompt, { courseId: course ? course.courseId ?? undefined : 'general' })
                    }}
                  >
                    {t('settings:choosePrompt')}
                  </BlueButton>
                )}
              </Box>
            </Box>
          </Box>
        )}
        {/* Right panel - prompt editor */}
        {isEditing && (
          <Box sx={{ display: 'flex', maxWidth: !isMobile ? '100%' : '90vw', flex: 1, overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', width: '100%', flex: 1, minHeight: 0 }}>
              <Paper variant="outlined" sx={{ p: 3, borderRadius: '12px', overflow: 'auto', maxHeight: '100%' }}>
                <PromptEditorV2 previewPrompt={previewPrompt} onDone={onDone} personal={isPersonal} courseId={courseId} />
              </Paper>
            </Box>
          </Box>
        )}
      </Box>

      {/* Delete prompt confirmation */}
      <ConfirmDialog
        open={!!deleteConfirm}
        title={t('settings:confirmDeletePromptTitle')}
        message={t('settings:confirmDeletePrompt', { name: deleteConfirm?.name })}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteConfirm(null)}
      />
    </Box>
  )
}

export default PromptModalV2
