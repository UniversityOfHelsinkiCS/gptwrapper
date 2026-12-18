import { useEffect, useState } from 'react'
import { Box, Divider, IconButton, Link, List, ListItemButton, ListItemIcon, ListItemText, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink, Navigate, Outlet, useLocation, useNavigate, useOutletContext, useParams, useResolvedPath } from 'react-router-dom'
import AddIcon from '@mui/icons-material/Add'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import ArticleIcon from '@mui/icons-material/Article'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import PeopleIcon from '@mui/icons-material/People'
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings'
import { getLanguageValue } from '@shared/utils'
import useCourse, { useCourseEnrolments } from '../../../hooks/useCourse'
import useCurrentUser from '../../../hooks/useCurrentUser'
import type { Course, Prompt } from '../../../types'
import { focusIndicatorStyle } from '../../../util/accessibility'
import { InfoBox } from '../../common/InfoBox'
import { StatusAnnouncer } from '../../common/accessibility/StatusAnnouncer'
import { announceToScreenReader } from '../../common/accessibility/SnackbarAnnouncer'
import { useConfirmDiscardChanges } from '../../Prompt/context'
import { courseCardButtonId } from '../CourseCardGallery'
import { PromptListItem, promptRowId } from '../PromptListItem'
import { usePromptState } from '../PromptState'
import { usePromptPanelState } from '../usePromptPanelState'
import { canManageCourse } from '../util'
import { CountBadge } from './CourseCard'
import CourseHeader from './CourseHeader'
import { useLocationStateFocus, type CourseViewLocationState, type PromptModalLocationState } from './locationState'

/** The parts of a course view: its prompts, and the sections listed below them */
export type CourseViewSection = 'prompts' | 'settings' | 'students' | 'admin'

export type CourseViewContext = {
  course: Course
  canManage: boolean
  isAdmin: boolean
  isMobile: boolean
  /** The part of the view shown in the right panel */
  section: CourseViewSection
  /** Path of a part of this course view */
  tabPath: (section: CourseViewSection) => string
  refetchCourse: () => void
  /** Preview and editor state of the course's prompts */
  panel: ReturnType<typeof usePromptPanelState>
  /** The course's prompts in name order */
  prompts: Prompt[]
  choosePrompt: (prompt: Prompt) => void
  /** On mobile, back from the right panel to the list of prompts and sections */
  backToList: () => void
}

export const useCourseView = () => useOutletContext<CourseViewContext>()

export const courseViewNavId = (section: CourseViewSection) => `course-view-nav-${section}`

const ADD_BUTTON_ID = 'create-course-prompt-button'
const PROMPTS_HEADER_ID = 'course-prompts-open'

/** With at most this many prompts the course's prompt list opens expanded */
const EXPANDED_PROMPT_LIST_MAX = 7

/** Icon of a section, in the list on the left and in the section's heading */
export const CourseSectionIcon = ({ section }: { section: Exclude<CourseViewSection, 'prompts'> }) => {
  if (section === 'students') return <PeopleIcon color="primary" />
  if (section === 'admin') return <AdminPanelSettingsIcon color="primary" />
  return <InfoOutlinedIcon color="primary" />
}

const sortPrompts = (prompts: Prompt[]) => [...prompts].sort((a, b) => a.name.localeCompare(b.name, 'fi', { sensitivity: 'base', numeric: true }))

const CourseView = ({ inChat = true }: { inChat?: boolean }) => {
  const { t } = useTranslation()
  const { courseId: chatCourseId = 'general', viewCourseId } = useParams()
  // The view's own path, wherever its routes are: its sections are below it
  const basePath = useResolvedPath('.').pathname
  const { user } = useCurrentUser()
  const { data: course, isLoading, isError, refetch } = useCourse(viewCourseId)
  const confirmDiscardChanges = useConfirmDiscardChanges()

  useLocationStateFocus(Boolean(course))

  const backState: PromptModalLocationState = { showCourses: true, focusId: course ? courseCardButtonId(course) : 'courses-open' }
  // A link back, not a breadcrumb trail: no navigation landmark of its own inside the modal
  const backLink = inChat && (
    <Box>
      <Link
        component={RouterLink}
        to={`/${chatCourseId}/prompts`}
        state={backState}
        onClick={(event) => {
          if (!confirmDiscardChanges()) event.preventDefault()
        }}
        color="text.primary"
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mt: 2, fontWeight: 600, ml: 1 }}
        data-testid="course-view-back"
      >
        <ArrowBackIcon fontSize="small" />
        {t('course:backToCourses')}
      </Link>
    </Box>
  )

  if (isLoading || !user) return <Box sx={{ flex: 1 }}>{backLink}</Box>

  if (isError || !course) {
    return (
      <Box sx={{ flex: 1 }}>
        {backLink}
        <InfoBox severity="warning" sx={{ mt: 2 }}>
          {t('course:courseViewUnavailable')}
        </InfoBox>
      </Box>
    )
  }

  return <LoadedCourseView key={course.id} course={course} basePath={basePath} isAdmin={Boolean(user.isAdmin)} refetchCourse={refetch} backLink={backLink} />
}

type LoadedCourseViewProps = {
  course: Course
  basePath: string
  isAdmin: boolean
  refetchCourse: () => void
  backLink: React.ReactNode
}

const LoadedCourseView = ({ course, basePath, isAdmin, refetchCourse, backLink }: LoadedCourseViewProps) => {
  const { t, i18n } = useTranslation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const location = useLocation()
  const navigate = useNavigate()
  const { activePrompt, selectPrompt } = usePromptState()

  const canManage = canManageCourse(course)
  const { data: enrolments } = useCourseEnrolments(course.courseId, canManage)
  const name = getLanguageValue(course.name, i18n.language)
  const prompts = sortPrompts(course.prompts ?? [])

  const tabPath = (section: CourseViewSection) => `${basePath}/${section}`
  const section: CourseViewSection = (['settings', 'students', 'admin'] as const).find((s) => location.pathname.startsWith(tabPath(s))) ?? 'prompts'

  const locationState = location.state as CourseViewLocationState | null

  // Preview the prompt asked for, or the one in use if it is on this course (not on mobile, where the list comes first)
  const requestedPromptId = locationState?.previewPromptId
  const initialPreview =
    prompts.find((prompt) => prompt.id === requestedPromptId) ?? (isMobile ? undefined : prompts.find((prompt) => prompt.id === activePrompt?.id))

  const panel = usePromptPanelState({
    initialPreview,
    fallbackFocusId: canManage ? ADD_BUTTON_ID : 'course-view-title',
    // The saved prompt is previewed, so show it in the list too
    onSaved: () => setShowPrompts(true),
  })
  const { previewPrompt, isEditing, confirmClose } = panel
  // A short list opens expanded, a long one too if one of its prompts is previewed
  const [showPrompts, setShowPrompts] = useState(prompts.length <= EXPANDED_PROMPT_LIST_MAX || Boolean(initialPreview))

  // Keep the preview in step with the course's prompts after they are refetched (edits, publishing, deletion)
  useEffect(() => {
    if (!previewPrompt || isEditing) return
    const current = course.prompts?.find((prompt) => prompt.id === previewPrompt.id)
    if (current !== previewPrompt) panel.setPreviewPrompt(current)
  }, [course.prompts])

  // On mobile, the element of the left panel that focus returns to once the panel is shown again
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null)
  useEffect(() => {
    if (!returnFocusId) return
    const timer = setTimeout(() => {
      document.getElementById(returnFocusId)?.focus()
      setReturnFocusId(null)
    }, 0)
    return () => clearTimeout(timer)
  }, [returnFocusId])

  const toPrompts = () => {
    if (section !== 'prompts') navigate(tabPath('prompts'))
  }

  // Said when the user opens a section, not when the view opens on one (focus is on the course's name then)
  const [sectionMessage, setSectionMessage] = useState('')

  const openSection = (target: Exclude<CourseViewSection, 'prompts'>, label: string) => {
    if (!confirmClose()) return
    panel.setIsEditing(false)
    setSectionMessage(t('accessibility:viewShown', { name: label }))
    if (target !== section) navigate(tabPath(target))
  }

  const previewFromList = (prompt: Prompt) => {
    panel.showPreview(prompt)
    toPrompts()
  }

  const createNew = () => {
    if (!confirmClose()) return
    panel.handleCreateNew(course.courseId ?? undefined)
    toPrompts()
  }

  const choosePrompt = (prompt: Prompt) => {
    if (!confirmClose()) return
    if (!course.courseId) return
    announceToScreenReader(t('accessibility:promptInUse', { prompt: prompt.name }))
    selectPrompt(prompt, { courseId: course.courseId })
  }

  const backToList = () => {
    if (!confirmClose()) return
    setReturnFocusId(
      section !== 'prompts' ? courseViewNavId(section) : previewPrompt ? promptRowId(previewPrompt) : canManage ? ADD_BUTTON_ID : PROMPTS_HEADER_ID,
    )
    panel.showPreview(undefined)
    toPrompts()
  }

  const sections: { section: Exclude<CourseViewSection, 'prompts'>; label: string; visible: boolean; count?: { value: number; label: string } }[] = [
    {
      section: 'settings',
      label: canManage ? t('course:infoAndSettings') : t('course:courseInfo'),
      visible: true,
    },
    {
      section: 'students',
      label: t('course:students'),
      visible: canManage,
      count: enrolments && { value: enrolments.length, label: t('course:studentCount', { count: enrolments.length }) },
    },
    { section: 'admin', label: t('common:admin'), visible: isAdmin },
  ]

  const rightPanelOpen = section !== 'prompts' || Boolean(previewPrompt) || isEditing

  const context: CourseViewContext = {
    course,
    canManage,
    isAdmin,
    isMobile,
    section,
    tabPath,
    refetchCourse,
    panel,
    prompts,
    choosePrompt,
    backToList,
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      {/* On mobile the right panel has its own way back, to this course's menu */}
      {(!isMobile || !rightPanelOpen) && backLink}

      <CourseHeader course={course} canManage={canManage} titleId="course-view-title" titleTestId={`course-view-title-for-${name}`} focusableTitle />
      <Divider sx={{ mb: 2 }} />

      <Box sx={{ display: 'flex', gap: 2, flex: 1, minHeight: 0 }}>
        {/* Left panel - the sections, then the course's prompts */}
        <Box
          role="region"
          aria-label={t('accessibility:courseMenu')}
          sx={{
            display: !isMobile || !rightPanelOpen ? 'flex' : 'none',
            width: !isMobile ? { sm: 240, md: 300, lg: 350 } : '100%',
            flexShrink: 0,
            flexDirection: 'column',
            // A long prompt list scrolls inside the panel instead of stretching the modal
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          {/* Sections, opened in the right panel */}
          <Box sx={{ mb: 1 }}>
            {sections
              .filter((item) => item.visible)
              .map((item) => (
                <ListItemButton
                  key={item.section}
                  id={courseViewNavId(item.section)}
                  selected={section === item.section}
                  aria-pressed={section === item.section}
                  onClick={() => openSection(item.section, item.label)}
                  sx={{ px: 1, borderRadius: 1, mb: 0.5, ...focusIndicatorStyle() }}
                  data-testid={courseViewNavId(item.section)}
                >
                  <ListItemIcon sx={{ minWidth: 40 }}>
                    <CourseSectionIcon section={item.section} />
                  </ListItemIcon>
                  <ListItemText primary={item.label} slotProps={{ primary: { variant: 'subtitle1', component: 'span', fontWeight: 600 } }} />
                  {item.count && <CountBadge count={item.count.value} label={item.count.label} />}
                </ListItemButton>
              ))}
            <StatusAnnouncer message={sectionMessage} />
          </Box>

          <Divider sx={{ mb: 1 }} />

          {/* Prompts header row, as "My prompts" in the prompt modal */}
          <Box sx={{ display: 'flex', alignItems: 'center', borderRadius: 1, '&:hover': { backgroundColor: 'action.hover' } }}>
            <ListItemButton
              id={PROMPTS_HEADER_ID}
              onClick={() => setShowPrompts((open) => !open)}
              sx={{ px: 1, borderRadius: 1, flex: 1, minWidth: 0, '&:hover': { backgroundColor: 'transparent' }, ...focusIndicatorStyle() }}
              data-testid="course-prompts-open"
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <ArticleIcon color="primary" />
              </ListItemIcon>
              <ListItemText
                primary={t('common:prompts')}
                slotProps={{ primary: { id: 'course-prompts-heading', variant: 'subtitle1', component: 'span', fontWeight: 600 } }}
              />
            </ListItemButton>
            <StatusAnnouncer message={showPrompts ? t('accessibility:promptListOpened', { name: t('common:prompts') }) : ''} />

            {canManage && (
              <Tooltip title={t('settings:saveNewPrompt')} describeChild>
                <IconButton
                  id={ADD_BUTTON_ID}
                  aria-label={t('settings:saveNewPrompt')}
                  aria-describedby="course-view-title"
                  onClick={createNew}
                  data-testid={`create-course-prompt-${course.courseId ?? course.id}-button`}
                  sx={{ color: 'primary.main', ...focusIndicatorStyle() }}
                >
                  <AddIcon />
                </IconButton>
              </Tooltip>
            )}

            <IconButton
              aria-label={t('accessibility:toggleCoursePrompts')}
              onClick={() => setShowPrompts((open) => !open)}
              aria-expanded={showPrompts}
              data-testid="course-prompts-toggle"
              sx={{ color: 'text.secondary', ...focusIndicatorStyle() }}
            >
              {showPrompts ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
            </IconButton>
          </Box>

          {showPrompts &&
            (prompts.length > 0 ? (
              <List sx={{ py: 0, ml: 4 }} aria-labelledby="course-prompts-heading">
                {prompts.map((prompt) => (
                  <PromptListItem
                    key={prompt.id}
                    prompt={prompt}
                    previewPromptId={section === 'prompts' ? previewPrompt?.id : undefined}
                    activePromptId={activePrompt?.id}
                    confirmClose={confirmClose}
                    choosePromptLabel={t('settings:choosePrompt')}
                    activeLabel={t('settings:promptInUse')}
                    onPreview={previewFromList}
                    onSelect={choosePrompt}
                  />
                ))}
              </List>
            ) : (
              <Box sx={{ ml: 6, mt: 1, mb: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  {t('settings:noPrompts')}
                </Typography>
              </Box>
            ))}
        </Box>

        <Divider sx={{ display: isMobile ? 'none' : 'flex' }} orientation="vertical" flexItem />

        {/* Right panel - prompt preview or editor, or a section */}
        {/* The padding keeps the 3px + 2px focus outline of the buttons at its edges inside the scrolling area */}
        <Box
          sx={{
            display: !isMobile || rightPanelOpen ? 'flex' : 'none',
            flexDirection: 'column',
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflowY: 'auto',
            px: 0.75,
            pb: 0.75,
          }}
        >
          <Outlet context={context} />
        </Box>
      </Box>
    </Box>
  )
}

/**
 * Where a course view opens: the previewed prompt if there is one, otherwise the course information. On mobile the
 * list of prompts and sections comes first.
 */
export const CourseViewIndex = () => {
  const { panel, isMobile, tabPath } = useCourseView()
  const location = useLocation()
  const section: CourseViewSection = isMobile || panel.previewPrompt ? 'prompts' : 'settings'
  return <Navigate to={tabPath(section)} state={location.state} replace />
}

export default CourseView
