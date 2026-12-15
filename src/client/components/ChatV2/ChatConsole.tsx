import { Box, Button, CircularProgress, IconButton, Tooltip, Typography, Divider } from '@mui/material'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { User } from '../../types'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ChatIcon from '@mui/icons-material/Chat'
import CloseIcon from '@mui/icons-material/Close'
import LibraryBooksIcon from '@mui/icons-material/LibraryBooks'
import { getLanguageValue } from '@shared/utils'
import { usePromptState } from './PromptState'
import useCourse from '../../hooks/useCourse'
import { consumePendingFocusTarget } from '../../util/accessibility'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import type { Prompt } from '../../types'
import { SectionLabel } from './general/SectionLabel'
import { darkSurfaceOutlineColor } from '../../theme'
import type { CourseViewLocationState } from './CourseView/locationState'

type SelectorRowProps = {
  icon: ReactNode
  label?: string | null
  placeholder: string
  onClick?: () => void
  onClear?: () => void
  clearTooltip?: string
  disabled?: boolean
  selectorTestId?: string
  clearTestId?: string
}

const SelectorRow = ({ icon, label, placeholder, onClick, disabled, selectorTestId }: SelectorRowProps) => {
  const hasValue = Boolean(label)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, px: 3, mt: 1 }}>
      <Box
        component="button"
        onClick={onClick}
        disabled={disabled}
        aria-haspopup="dialog"
        data-testid={selectorTestId}
        id={selectorTestId}
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          border: 'none',
          borderRadius: 1.5,
          px: 1,
          py: 0.75,
          textAlign: 'left',
          cursor: disabled ? 'default' : 'pointer',
          fontFamily: 'inherit',
          fontSize: '0.875rem',
          fontWeight: 400,
          color: 'text.secondary',
          backgroundColor: hasValue ? 'action.hover' : 'transparent',
          transition: 'background-color .15s ease',
          '&:hover': { backgroundColor: disabled ? 'transparent' : 'action.selected' },
        }}
      >
        <Box sx={{ display: 'flex', flexShrink: 0, color: hasValue ? 'primary.main' : 'text.disabled', '& svg': { fontSize: 18 } }}>{icon}</Box>
        <Box sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label || placeholder}</Box>
        <ChevronRightIcon sx={{ fontSize: 16, color: 'text.disabled', flexShrink: 0 }} />
      </Box>
    </Box>
  )
}

type ContextCardProps = {
  courseLabel?: string | null
  prompt?: Prompt | undefined
  /** Set while the prompt is loading: its stored name, shown with a spinner. */
  loadingPromptName?: string
  ragLabel?: string | null
  ragHidden?: boolean | null
  canAccessSourceMaterials?: boolean
  onClear?: () => void
  clearTooltip?: string
  contextCardId?: string
  clearTestId?: string
}

const ContextCard = ({
  courseLabel,
  prompt,
  loadingPromptName,
  ragLabel,
  ragHidden,
  canAccessSourceMaterials,
  onClear,
  clearTooltip,
  contextCardId,
  clearTestId,
}: ContextCardProps) => {
  const { t } = useTranslation()
  const promptLabel = prompt?.name
  const promptDescription = prompt?.userInstructions
  const promptType = prompt?.type

  const hasPrompt = Boolean(promptLabel)
  const hasType = promptType === 'CHAT_INSTANCE' || promptType === 'PERSONAL' || promptType === 'UNIVERSITY'
  const hasDescription = Boolean(promptDescription)
  const typeLabel = hasType
    ? promptType === 'CHAT_INSTANCE'
      ? courseLabel
      : t(`sidebar:${promptType === 'PERSONAL' ? 'myPrompt' : 'universityPrompt'}`)
    : null

  const showRagLabel = Boolean(ragLabel) && (promptType === 'PERSONAL' || !ragHidden || canAccessSourceMaterials)

  const [descExpanded, setDescExpanded] = useState(false)
  const [descOverflows, setDescOverflows] = useState(false)
  const descRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    setDescExpanded(false)
  }, [prompt?.id])

  useEffect(() => {
    const el = descRef.current
    if (!el || descExpanded) return
    const measure = () => setDescOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [promptDescription, descExpanded])

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, px: 3, mt: 1 }}>
      <Box
        sx={(theme) => ({
          flex: 1,
          minWidth: 0,
          border: '1.5px dashed',
          borderColor: 'transparent',
          borderRadius: 2,
          backgroundColor: 'action.hover',
          ...theme.applyStyles('dark', { borderColor: darkSurfaceOutlineColor }),
        })}
      >
        <Box
          data-testid={contextCardId}
          id={contextCardId}
          sx={{
            position: 'relative',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'stretch',
            gap: 0.75,
            border: 'none',
            borderRadius: 2,
            background: 'transparent',
            px: 1.5,
            py: 1.25,
            pr: 4,
            textAlign: 'left',
            fontFamily: 'inherit',
            fontWeight: 500,
            color: 'text.primary',
          }}
        >
          {!hasPrompt && loadingPromptName !== undefined ? (
            <Box data-testid="prompt-loading" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
              <CircularProgress size={16} aria-label={t('chat:promptLoading')} />
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: '0.9375rem', fontWeight: 700, color: 'text.primary' }}>
                {loadingPromptName || t('chat:promptLoading')}
              </Typography>
            </Box>
          ) : !hasPrompt ? (
            <Typography
              noWrap
              sx={{
                flex: 1,
                minWidth: 0,
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'normal',
                fontSize: '0.875rem',
                fontWeight: 400,
                color: 'text.secondary',
              }}
            >
              {t('chat:noPrompt')}
            </Typography>
          ) : (
            <>
              {hasType && (
                <Box sx={{ display: 'flex', gap: 0.75, minWidth: 0, mb: 1 }}>
                  <Typography
                    sx={{
                      minWidth: 0,
                      fontSize: '0.6875rem',
                      fontWeight: 700,
                      letterSpacing: '0.05em',

                      color: 'text.secondary',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'normal',
                    }}
                  >
                    {typeLabel}
                  </Typography>
                </Box>
              )}
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', flexShrink: 0, color: 'primary.main', '& svg': { fontSize: 18 } }}>
                  <ChatIcon />
                </Box>
                <Typography
                  noWrap
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    color: 'text.primary',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'normal',
                  }}
                >
                  {promptLabel}
                </Typography>
              </Box>
              {hasDescription && (
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.25, minWidth: 0, mt: 1 }}>
                  <Typography
                    ref={descRef}
                    sx={{
                      minWidth: 0,
                      fontSize: '0.6875rem',
                      fontWeight: 500,
                      letterSpacing: '0.05em',

                      color: 'text.secondary',
                      display: '-webkit-box',
                      WebkitLineClamp: descExpanded ? 'unset' : 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {promptDescription}
                  </Typography>
                  {(descOverflows || descExpanded) && (
                    <Button
                      variant="text"
                      size="small"
                      aria-expanded={descExpanded}
                      onClick={() => setDescExpanded((expanded) => !expanded)}
                      sx={{
                        p: 0,
                        mt: 0.3,
                        minWidth: 0,
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        textTransform: 'none',
                      }}
                    >
                      {descExpanded ? t('chat:showLessDescription') : t('chat:showFullDescription')}
                    </Button>
                  )}
                </Box>
              )}
              {showRagLabel && (
                <Box sx={{ display: 'flex', gap: 0.75, minWidth: 0, mt: 1 }}>
                  <Typography
                    sx={{
                      minWidth: 0,
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      letterSpacing: '0.05em',
                      color: 'text.secondary',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'normal',
                    }}
                  >
                    {t('sidebar:sourceMaterialInUse')}
                    {ragLabel}
                  </Typography>
                </Box>
              )}
            </>
          )}
          {onClear && (
            <Tooltip title={clearTooltip ?? ''} placement="right">
              <IconButton
                size="small"
                onClick={onClear}
                aria-label={clearTooltip ?? t('common:close')}
                data-testid={clearTestId}
                sx={{ position: 'absolute', top: 4, right: 4, color: 'text.secondary', '&:hover': { color: 'text.primary' } }}
              >
                <CloseIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>
    </Box>
  )
}

export default function ChatConsole({ user }: { user?: User | null }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { courseId } = useParams()
  const { t, i18n } = useTranslation()
  const { activePrompt, isPromptLoading, loadingPromptName, selectPrompt } = usePromptState()
  const isCourseChat = Boolean(courseId) && courseId !== 'general'
  const { data: course } = useCourse(isCourseChat ? courseId : undefined)
  const isEmployeeOrAdmin = user?.isEmployee || user?.isAdmin
  const canAccessSourceMaterials = isEmployeeOrAdmin || user?.iamGroups.includes('grp-currechat-teachers')

  const promptsPath = `/${courseId ?? 'general'}/prompts`
  const courseLabel = isCourseChat ? (course ? getLanguageValue(course.name, i18n.language) : '') : undefined

  // With a prompt of this course in use, open the course's view on that prompt; otherwise the list of courses and prompts
  const openCoursesAndPrompts = () => {
    if (isCourseChat && course && activePrompt?.type === 'CHAT_INSTANCE' && activePrompt.chatInstanceId === course.id) {
      const state: CourseViewLocationState = { previewPromptId: activePrompt.id, focusId: 'course-view-title' }
      navigate(`/${courseId}/course/${courseId}`, { state })
      return
    }
    navigate(promptsPath)
  }

  useEffect(() => {
    consumePendingFocusTarget()
  }, [location.pathname, activePrompt])

  return (
    <Box sx={{ pb: 1 }}>
      <Box sx={{ mb: 1 }}>
        <SelectorRow icon={<ChatIcon />} placeholder={t('sidebar:coursesAndPrompts')} onClick={openCoursesAndPrompts} selectorTestId="choose-prompt-button" />
      </Box>

      {canAccessSourceMaterials && (
        <Box sx={{ mb: 1 }}>
          <SelectorRow
            icon={<LibraryBooksIcon />}
            placeholder={t('sidebar:sourceMaterials')}
            onClick={() => navigate(`/${courseId ?? 'general'}/userrags`)}
            selectorTestId="openSourceMaterialsButton"
          />
        </Box>
      )}
      <Divider />
      <Box sx={{ mt: 1 }} data-testid={activePrompt ? 'prompt-name' : undefined}>
        <SectionLabel>{t('common:prompt')}</SectionLabel>
        <ContextCard
          courseLabel={courseLabel}
          prompt={activePrompt}
          loadingPromptName={isPromptLoading ? loadingPromptName ?? '' : undefined}
          ragLabel={activePrompt?.ragIndex?.metadata.name}
          ragHidden={activePrompt?.ragHidden}
          canAccessSourceMaterials={Boolean(canAccessSourceMaterials)}
          onClear={
            activePrompt || isPromptLoading
              ? () => {
                  const target = document.getElementById('choose-prompt-button')
                  if (target) target.focus()
                  announceToScreenReader(t('accessibility:promptCleared'))
                  // Back to the general chat, see `selectPrompt` (a conversation with messages keeps its prompt)
                  selectPrompt(undefined, { courseId: 'general' })
                }
              : undefined
          }
          clearTooltip={t('sidebar:promptNone')}
          contextCardId="prompt-context"
        />
      </Box>
    </Box>
  )
}
