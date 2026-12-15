import { Box, Divider, List, ListItemButton, ListItemText, Typography, Paper, IconButton, ListItemIcon, Tooltip, Switch, FormControlLabel } from '@mui/material'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import useCurrentUser from '../../hooks/useCurrentUser'
import type { Prompt as PromptType } from '../../types'
import { PromptEditorV2 } from '../Prompt/PromptEditorV2'
import { usePromptState } from './PromptState'
import { useMediaQuery, useTheme } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { BlueButton, OutlineButtonBlue } from './general/Buttons.tsx'
import ConfirmDialog from './general/ConfirmDialog'
import AddIcon from '@mui/icons-material/Add'
import PersonIcon from '@mui/icons-material/Person'
import SchoolIcon from '@mui/icons-material/School'
import PromptPreview from './PromptPreview.tsx'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import useUserCourses from '../../hooks/useUserCourses'
import { canManageCourse } from './util'
import AccountBalanceIcon from '@mui/icons-material/AccountBalance'
import UniversityPromptGallery from './UniversityPromptGallery.tsx'
import CourseCardGallery from './CourseCardGallery.tsx'
import { PromptListItem } from './PromptListItem.tsx'
import { usePromptPanelState } from './usePromptPanelState'
import { focusIndicatorStyle, switchFocusIndicatorStyle } from '../../util/accessibility'
import { StatusAnnouncer } from '../common/accessibility/StatusAnnouncer.tsx'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer.ts'
import { useLocationStateFocus, type CourseViewLocationState, type PromptModalLocationState } from './CourseView/locationState'

const PromptModalV2 = () => {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const { activePrompt, selectPrompt, myPrompts } = usePromptState()
  const location = useLocation()
  const navigate = useNavigate()
  const { courseId: chatCourseId } = useParams()
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const locationState = location.state as PromptModalLocationState | null
  // When opened from elsewhere (e.g. RAG index view), preview the given prompt instead of the active one
  const initialPreviewPromptId = locationState?.previewPromptId
  const { data: initialPreviewPrompt } = useQuery<PromptType>({
    queryKey: [`/prompts/${initialPreviewPromptId}`],
    enabled: Boolean(initialPreviewPromptId),
  })
  // The university prompt gallery is admin-only for now
  const canSeeUniversityPrompts = Boolean(user?.isAdmin)
  // Back from a course view, or nothing else to show: the course cards
  const opensOnCourses = Boolean(locationState?.showCourses) || (!initialPreviewPromptId && !activePrompt && !canSeeUniversityPrompts)
  const opensOnGallery =
    !opensOnCourses &&
    canSeeUniversityPrompts &&
    (initialPreviewPromptId
      ? initialPreviewPrompt?.type === 'UNIVERSITY'
      : !activePrompt || activePrompt.type === 'UNIVERSITY' || activePrompt.type === 'TEMPLATE')

  const [showUniversityPrompts, setShowUniversityPrompts] = useState(!isMobile && opensOnGallery)
  // On mobile the navigation is shown first, unless coming back to the cards from a course view
  const [showCourses, setShowCourses] = useState(opensOnCourses && (!isMobile || Boolean(locationState?.showCourses)))

  const panel = usePromptPanelState({
    initialPreview: isMobile || opensOnGallery || opensOnCourses || initialPreviewPromptId ? undefined : activePrompt,
    fallbackFocusId: 'close-template-modal',
    // An admin may have started from the university prompt gallery; show the saved prompt instead
    onSaved: () => {
      setShowUniversityPrompts(false)
      setShowCourses(false)
    },
  })
  const { previewPrompt, isEditing, confirmClose } = panel

  const [showMyPrompts, setShowMyPrompts] = useState(myPrompts.some((p) => p.id === previewPrompt?.id) || false)

  const { courses = [], isLoading } = useUserCourses()
  const copyTargets = courses.filter(canManageCourse)

  useLocationStateFocus(!isLoading)

  useEffect(() => {
    if (!initialPreviewPrompt) return
    if (opensOnGallery) {
      setShowUniversityPrompts(!isMobile)
      panel.setPreviewPrompt(undefined)
      return
    }
    setShowUniversityPrompts(false)
    setShowCourses(false)
    panel.setPreviewPrompt(initialPreviewPrompt)
    if (myPrompts.some((p) => p.id === initialPreviewPrompt.id)) setShowMyPrompts(true)
  }, [initialPreviewPrompt])

  const showPromptPreview = (prompt: PromptType | undefined) => {
    setShowUniversityPrompts(false)
    setShowCourses(false)
    panel.showPreview(prompt)
  }

  const openUniversityPrompts = () => {
    if (!canSeeUniversityPrompts) return
    if (!confirmClose()) return
    setShowUniversityPrompts(true)
    setShowCourses(false)
    panel.showPreview(undefined)
  }

  const openCourses = () => {
    if (!confirmClose()) return
    setShowCourses(true)
    setShowUniversityPrompts(false)
    panel.showPreview(undefined)
  }

  const openCourseView = (courseId: string, state: CourseViewLocationState = {}) => {
    if (!confirmClose()) return
    const courseViewState: CourseViewLocationState = { focusId: 'course-view-title', ...state }
    navigate(`/${chatCourseId}/course/${courseId}`, { state: courseViewState })
  }

  const handleCreateNew = () => {
    setShowUniversityPrompts(false)
    setShowCourses(false)
    panel.handleCreateNew()
  }

  const handleMobileBackToPromptList = () => {
    panel.showPreview(undefined)
    setShowUniversityPrompts(false)
    setShowCourses(false)
  }

  const handleSelectUniversityPrompt = (prompt: PromptType) => {
    if (!confirmClose()) return
    announceToScreenReader(t('accessibility:promptInUse', { prompt: prompt.name }))
    selectPrompt(prompt, { courseId: 'general' })
  }

  // The course of a course prompt previewed here (the active one, or one opened from elsewhere)
  const previewPromptCourse = courses.find((course) => course.id === previewPrompt?.chatInstanceId)
  // Teachers can preview a course prompt as an enrolled student sees it. Not offered on mobile.
  const canViewAsStudent = !isMobile && previewPrompt?.type === 'CHAT_INSTANCE' && Boolean(user?.isAdmin || canManageCourse(previewPromptCourse))

  const sortedMyPrompts = myPrompts.sort((a, b) => a.name.localeCompare(b.name, 'fi', { sensitivity: 'base', numeric: true }))

  if (!user || isLoading) return null

  const rightPanelOpen = Boolean(previewPrompt) || isEditing || showUniversityPrompts || showCourses
  const showsPromptPreview = Boolean(previewPrompt) && !showUniversityPrompts && !showCourses

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <StatusAnnouncer
        message={isEditing ? t('accessibility:formOpened', { form: previewPrompt ? t('accessibility:editPromptForm') : t('settings:saveNewPrompt') }) : ''}
      />
      <Box sx={{ display: 'flex', gap: 2, flex: 1, minHeight: 0 }}>
        {/* Left panel - navigation */}
        <Box
          sx={{
            display: !isMobile || !rightPanelOpen ? 'flex' : 'none',
            width: !isMobile ? { sm: 240, md: 300, lg: 350 } : '90vw',
            flexDirection: 'column',
          }}
        >
          <Box sx={{ overflowY: 'auto', mt: 2, position: 'relative' }} role="region" aria-label={t('common:prompts')}>
            {/* University prompts — opens the gallery in the right panel. Admin only for now. */}
            {canSeeUniversityPrompts && (
              <Box>
                <ListItemButton
                  id="university-prompts-open"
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
                <StatusAnnouncer message={showUniversityPrompts ? t('accessibility:viewShown', { name: t('uniPrompts:title') }) : ''} />
              </Box>
            )}

            {/* Courses — opens the course cards in the right panel */}
            <Box>
              <ListItemButton
                id="courses-open"
                selected={showCourses}
                onClick={openCourses}
                sx={{ px: 1, borderRadius: 1, mb: 0.5, ...focusIndicatorStyle() }}
                data-testid="courses-open"
                aria-pressed={showCourses}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <SchoolIcon color="primary" />
                </ListItemIcon>
                <ListItemText primary={t('settings:courses')} slotProps={{ primary: { variant: 'subtitle1', component: 'span', fontWeight: 600 } }} />
              </ListItemButton>
              <StatusAnnouncer message={showCourses ? t('accessibility:viewShown', { name: t('settings:courses') }) : ''} />
            </Box>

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
                  onClick={handleCreateNew}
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
                {showMyPrompts ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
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
                    onPreview={showPromptPreview}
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
          </Box>
        </Box>
        <Divider sx={{ display: isMobile ? 'none' : 'flex' }} orientation="vertical" flexItem />
        {/* Right panel - preview */}
        {!isEditing && (
          <Box
            sx={{
              display: !isMobile || rightPanelOpen ? 'flex' : 'none',
              maxWidth: !isMobile ? '100%' : '90vw',
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{ display: 'flex', flexDirection: 'column', width: '100%', flex: 1, minWidth: 0, minHeight: 0, mt: 2, mx: 0.75 }}
              // The galleries are named regions of their own; only a prompt's preview needs one here
              role={showsPromptPreview ? 'region' : undefined}
              aria-label={showsPromptPreview ? t('accessibility:promptPreview') : undefined}
            >
              {isMobile && rightPanelOpen && (
                <Box sx={{ mb: 1 }}>
                  <OutlineButtonBlue onClick={() => handleMobileBackToPromptList()}>
                    <ArrowBackIcon />
                    {t('prompt:backToPromptList')}
                  </OutlineButtonBlue>
                </Box>
              )}
              {showUniversityPrompts && canSeeUniversityPrompts ? (
                <UniversityPromptGallery onSelect={handleSelectUniversityPrompt} copyTargets={copyTargets} onCopied={() => {}} />
              ) : showCourses ? (
                <CourseCardGallery courses={courses} onOpen={(course) => course.courseId && openCourseView(course.courseId)} />
              ) : previewPrompt ? (
                <PromptPreview
                  prompt={previewPrompt}
                  handleEdit={panel.handleEdit}
                  handleDelete={panel.handleDelete}
                  courses={courses}
                  copyTargets={copyTargets}
                  onCopied={() => {}}
                  onPublishedChange={panel.handlePublishedChange}
                  viewAsStudent={panel.studentView && canViewAsStudent}
                />
              ) : (
                <Box sx={{ display: 'flex', justifyContent: 'center', height: '100%', color: 'text.secondary' }}>
                  <Typography>{t('settings:noPrompt')}</Typography>
                </Box>
              )}
              {/* Preview action buttons */}
              <Box sx={{ mb: 1, pt: 2, display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-end' }}>
                {canViewAsStudent && showsPromptPreview && (
                  <FormControlLabel
                    control={<Switch checked={panel.studentView} onChange={(e) => panel.setStudentView(e.target.checked)} data-testid="student-view-toggle" />}
                    label={t('prompt:viewAsStudent')}
                    sx={{ ml: 0, mr: 'auto', ...switchFocusIndicatorStyle }}
                  />
                )}
                {showsPromptPreview && previewPrompt && previewPromptCourse?.courseId && (
                  <OutlineButtonBlue
                    data-testid="open-course-view-from-prompt"
                    onClick={() => openCourseView(previewPromptCourse.courseId as string, { previewPromptId: previewPrompt.id })}
                  >
                    {t('course:openCourseView')}
                  </OutlineButtonBlue>
                )}
                {showsPromptPreview && previewPrompt && (
                  <BlueButton
                    data-testid="change-to-prompt-button"
                    variant="contained"
                    onClick={() => {
                      if (!confirmClose()) return
                      announceToScreenReader(t('accessibility:promptInUse', { prompt: previewPrompt.name }))
                      // A course prompt in its course's chat, others in the general chat
                      selectPrompt(previewPrompt, { courseId: previewPromptCourse ? previewPromptCourse.courseId ?? undefined : 'general' })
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
                <PromptEditorV2 previewPrompt={previewPrompt} onDone={panel.onDone} personal={panel.isPersonal} courseId={panel.editCourseId} />
              </Paper>
            </Box>
          </Box>
        )}
      </Box>

      {/* Delete prompt confirmation */}
      <ConfirmDialog
        open={!!panel.deleteConfirm}
        title={t('settings:confirmDeletePromptTitle')}
        message={t('settings:confirmDeletePrompt', { name: panel.deleteConfirm?.name })}
        onConfirm={panel.handleDeleteConfirm}
        onCancel={() => panel.setDeleteConfirm(null)}
      />
    </Box>
  )
}

export default PromptModalV2
