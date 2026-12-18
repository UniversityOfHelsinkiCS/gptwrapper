import { PUBLIC_URL } from '@config'
import { ContentCopyOutlined, EditOutlined, LinkOutlined, VisibilityOffOutlined, VisibilityOutlined } from '@mui/icons-material'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import {
  Box,
  Chip,
  Divider,
  FormControlLabel,
  Switch,
  Typography,
  Paper,
  Tooltip,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Dialog,
  DialogContent,
  DialogTitle,
} from '@mui/material'
import { enqueueSnackbar } from '../common/Snackbar'
import { useTranslation } from 'react-i18next'
import useCourse from '../../hooks/useCourse'
import { InfoBox } from '../common/InfoBox'
import useCurrentUser from '../../hooks/useCurrentUser'
import type { Prompt, Course } from '../../types'
import { canManageCourse, formatPublishAt } from './util'
import { usePromptState } from './PromptState'
import PsychologyIcon from '@mui/icons-material/Psychology'
import { useMediaQuery, useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { accessibleTextColor, monospaceStyle } from '../../theme'
import BookmarksIcon from '@mui/icons-material/Bookmarks'
import { useRagIndexDetails } from '../Rag/api.ts'
import { orderBy } from 'lodash'
import { useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CopyPromptMenu from './CopyPromptMenu.tsx'
import type { CoursesViewCourse } from '../../hooks/useUserCourses'
import { canCopyPrompt } from '@shared/promptPermissions'
import { isPromptDraft, isPromptScheduled } from '@shared/prompt'
import { getApiErrorMessage } from '../../util/apiClient'
import { switchFocusIndicatorStyle } from '../../util/accessibility'
import CodeIcon from '@mui/icons-material/Code'
import CloseIcon from '@mui/icons-material/Close'
import CourseEmbedding from '../Courses/Course/CourseEmbedding'
import { StatusAnnouncer } from '../common/accessibility/StatusAnnouncer.tsx'

const ragFileBadge = (filename: string, fileType?: string) => {
  const ext = filename.includes('.') ? filename.split('.').pop()?.toUpperCase() : fileType?.split('/').pop()?.toUpperCase()
  const label = (ext ?? 'FILE').slice(0, 4)

  if (label === 'PDF') return { label, palette: 'error' as const }
  if (label === 'PPTX' || label === 'PPT') return { label, palette: 'warning' as const }
  if (label === 'PNG' || label === 'JPG' || label === 'JPEG') return { label, palette: 'secondary' as const }
  return { label, palette: 'primary' as const }
}

const PromptPreview = ({
  prompt,
  handleEdit,
  handleDelete,
  courses,
  copyTargets,
  onCopied,
  onPublishedChange,
  viewAsStudent,
}: {
  prompt: Prompt
  handleEdit: (courseId?: string) => void
  handleDelete: (event: React.MouseEvent<HTMLButtonElement>, prompt: Prompt) => void
  courses: Course[]
  /** Courses the user may copy into — narrower than `courses`, which includes enrolments. */
  copyTargets: CoursesViewCourse[]
  onCopied: (course?: CoursesViewCourse) => void
  onPublishedChange: (promptId: string, published: boolean) => void
  /** Render the preview as an enrolled student sees it. */
  viewAsStudent: boolean
}) => {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const { myPrompts, setPromptPublishedMutation } = usePromptState()
  const publishedLabelId = useId()
  const [publishing, setPublishing] = useState(false)
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const navigate = useNavigate()
  const { courseId: routeCourseId } = useParams()
  const [copyAnchor, setCopyAnchor] = useState<HTMLElement | null>(null)
  const promptCourse = courses.find((course) => course.id === prompt?.chatInstanceId)
  const courseId = promptCourse?.courseId ?? 'general'
  const { data: chatInstance } = useCourse(courseId)

  const rag = prompt.ragIndex

  const hasFullAccess = canManageCourse(chatInstance)

  // A university or template prompt has no course, so isAdmin decides there.
  const canManagePrompt = Boolean(user?.isAdmin || hasFullAccess)

  const isPersonalPrompt = prompt.type === 'PERSONAL' || myPrompts.some((p) => p.id === prompt.id)

  const canManage = canManagePrompt && !viewAsStudent

  const canEditPrompt = !viewAsStudent && !!user && (prompt.userId === user.id || user.isAdmin)
  const isCoursePrompt = prompt.type === 'CHAT_INSTANCE'
  const isDraft = isPromptDraft(prompt)
  const isScheduled = isPromptScheduled(prompt)
  const canPublish = isCoursePrompt && !viewAsStudent && !!user && (prompt.userId === user.id || user.isAdmin)
  const showCopyPrompt = !viewAsStudent && !!user && canCopyPrompt({ isAdmin: user.isAdmin, isOwner: prompt.userId === user.id, isResponsible: hasFullAccess })
  const shouldFetchRagDetails = canManagePrompt || isPersonalPrompt || (!!user && prompt.userId === user.id)
  const ragIndexId = prompt.ragIndex === null ? null : prompt.ragIndexId ? prompt.ragIndexId : null
  const { data: fetchedRagDetails } = useRagIndexDetails(ragIndexId, shouldFetchRagDetails)
  // Students never get the file list, only the source material name
  const ragDetails = viewAsStudent ? undefined : fetchedRagDetails

  const ragFiles = ragDetails?.ragFiles.filter((file) => !file.error) ?? []

  const [embeddingModalOpen, setEmbeddingModalOpen] = useState(false)

  const handleCopyLink = (event: React.MouseEvent<HTMLButtonElement>, prompt: Prompt) => {
    event.stopPropagation()
    const link = `${window.location.origin}${PUBLIC_URL}/${chatInstance?.courseId}?promptId=${prompt.id}`
    navigator.clipboard.writeText(link)
    enqueueSnackbar(t('common:copiedToClipboard'), { variant: 'success' })
  }

  const handleTogglePublished = async (published: boolean) => {
    if (publishing) return
    setPublishing(true)
    try {
      const updated = await setPromptPublishedMutation({ id: prompt.id, published })
      onPublishedChange(prompt.id, updated.published ?? published)
      enqueueSnackbar(t(published ? 'prompt:publishedPrompt' : 'prompt:unpublishedPrompt', { name: prompt.name }), { variant: 'success' })
    } catch (error: any) {
      enqueueSnackbar(getApiErrorMessage(error) ?? t('error:unexpected'), { variant: 'error' })
    } finally {
      setPublishing(false)
    }
  }

  if (!user) return null

  return (
    <>
      <StatusAnnouncer message={t('accessibility:previewOpened', { name: prompt.name })} />
      <Paper variant="outlined" sx={{ p: 3, borderRadius: '12px', overflow: 'auto', maxHeight: '100%' }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            gridTemplateAreas: { xs: '"owner actions" "title title"', sm: '"owner owner" "title actions"' },
            alignItems: 'center',
            columnGap: 1,
            mb: 2,
          }}
        >
          {canManage ? (
            <Box sx={{ gridArea: 'owner' }}>
              {(() => {
                const promptCreator = chatInstance?.responsibilities.find((u) => u.user.id === prompt.userId)
                const hasCreatorInfo = promptCreator && promptCreator.user.first_names && promptCreator.user.last_name
                return (
                  <>
                    {hasCreatorInfo ? (
                      <Box display="flex" alignItems="center" gap={1}>
                        <Typography variant="body2" fontWeight="light" data-testid={`prompt-preview-creator-for-${prompt.name}`}>
                          {`${promptCreator.user.first_names.split(' ')[0]} ${promptCreator.user.last_name}`}
                        </Typography>
                      </Box>
                    ) : null}
                  </>
                )
              })()}
            </Box>
          ) : (
            <Box sx={{ gridArea: 'owner' }}>
              {!viewAsStudent && user.id === prompt.userId && user.firstNames ? (
                <Typography variant="body2" fontWeight="light" data-testid={`prompt-preview-creator-for-${prompt.name}`}>
                  {`${user.firstNames.split(' ')[0]} ${user.lastName ?? ''}`}
                </Typography>
              ) : null}
            </Box>
          )}
          <Box sx={{ gridArea: 'actions', display: 'flex', gap: 0.5, alignItems: 'center', justifySelf: 'end' }}>
            {canEditPrompt && (
              <Tooltip arrow placement="bottom" title={t('prompt:editPromptTooltip')}>
                <IconButton
                  id="edit-prompt-button"
                  size="small"
                  onClick={() => handleEdit(courseId)}
                  aria-label={t('prompt:editPrompt', { name: prompt.name })}
                  color="primary"
                  data-testid={`edit-prompt-${prompt.name}`}
                >
                  <EditOutlined fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {showCopyPrompt && (
              <Tooltip arrow placement="bottom" title={t('prompt:copyPromptTooltip')}>
                <IconButton
                  size="small"
                  onClick={(e) => setCopyAnchor(e.currentTarget)}
                  aria-label={t('accessibility:itemAction', { action: t('prompt:copyPromptTooltip'), item: prompt.name })}
                  aria-haspopup="menu"
                  aria-expanded={Boolean(copyAnchor)}
                  color="primary"
                  data-testid="copy-prompt-button"
                >
                  <ContentCopyOutlined fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {!isPersonalPrompt && (
              <Tooltip arrow placement="bottom" title={t('prompt:copyPromptUrlTooltip')}>
                <IconButton
                  size="small"
                  onClick={(e) => handleCopyLink(e, prompt)}
                  aria-label={t('accessibility:itemAction', { action: t('prompt:copyPromptUrlTooltip'), item: prompt.name })}
                >
                  <LinkOutlined fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {canManage && courseId != 'general' && (
              <Tooltip title={t('course:moodleEmbedding')}>
                <IconButton aria-label={t('course:moodleEmbedding')} onClick={() => setEmbeddingModalOpen(true)} data-testid="open-course-embedding-button">
                  <CodeIcon color="primary" />
                </IconButton>
              </Tooltip>
            )}
            {canEditPrompt && (
              <Tooltip arrow placement="bottom" title={t('prompt:deletePromptTooltip')}>
                <IconButton
                  size="small"
                  onClick={(event) => handleDelete(event, prompt)}
                  aria-label={t('accessibility:itemAction', { action: t('prompt:deletePromptTooltip'), item: prompt.name })}
                  color="error"
                  data-testid={`delete-prompt-${prompt.name}`}
                >
                  <DeleteOutline fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Box>
          <Box sx={{ gridArea: 'title', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1 }}>
            <Typography variant="h4" component="h3" fontWeight="bold" data-testid={`prompt-preview-title-for-${prompt.name}`} sx={{ wordBreak: 'break-word' }}>
              {prompt.name}
            </Typography>
            {isDraft &&
              (canPublish || canManage) &&
              (isScheduled && prompt.publishAt ? (
                <Chip
                  label={t('prompt:scheduledAt', { date: formatPublishAt(prompt.publishAt) })}
                  size="small"
                  variant="outlined"
                  sx={(theme) => ({ color: accessibleTextColor(theme, 'info'), borderColor: accessibleTextColor(theme, 'info') })}
                  data-testid={`prompt-scheduled-${prompt.name}`}
                />
              ) : (
                <Chip label={t('uniPrompts:draft')} size="small" variant="outlined" color="error" />
              ))}
          </Box>
        </Box>
        {canPublish ? (
          <Box sx={{ mb: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={!isDraft}
                  onChange={(e) => handleTogglePublished(e.target.checked)}
                  slotProps={{ input: { 'aria-labelledby': publishedLabelId } }}
                  sx={{ ...switchFocusIndicatorStyle }}
                  data-testid={`publish-prompt-${prompt.name}`}
                />
              }
              label={<span id={publishedLabelId}>{t('uniPrompts:published')}</span>}
            />
          </Box>
        ) : null}
        {prompt.userInstructions && (
          <Box sx={{ mb: 3 }}>
            <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {prompt.userInstructions}
            </Typography>
          </Box>
        )}
        <Divider sx={{ my: 3 }} />
        <Box sx={{ mb: 3 }}>
          <Box gap={1} sx={{ display: 'flex', alignItems: 'center', mb: 1.5, justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <PsychologyIcon color="secondary" />
              <Typography variant="subtitle1" component="h4" fontWeight="bold" color="text.primary">
                {t('prompt:promptModelSettings')}
              </Typography>
            </Box>
            {!isPersonalPrompt && canManage && (
              <Box display="flex" alignItems="center" gap={1}>
                {prompt.hidden ? <VisibilityOffOutlined color="error" fontSize="inherit" /> : <VisibilityOutlined color="success" fontSize="inherit" />}
                <Typography variant="body2">{`${t(prompt.hidden ? 'prompt:promptHidden' : 'prompt:promptNotHidden')}`}</Typography>
              </Box>
            )}
          </Box>
          {!isPersonalPrompt && prompt.hidden && !canManage ? (
            <InfoBox icon={<VisibilityOffOutlined fontSize="inherit" />} severity="info" sx={{ mt: 1.5 }}>
              {t('common:hiddenPromptInfo')}
            </InfoBox>
          ) : (
            <Paper sx={{ p: 3, mt: 1.5, backgroundColor: alpha(theme.palette.primary.main, 0.08), ...(!isMobile && { maxHeight: '300px', overflow: 'auto' }) }}>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: 'text.primary', ...monospaceStyle }}>
                {prompt.systemMessage || '—'}
              </Typography>
            </Paper>
          )}
        </Box>
        {(!isPersonalPrompt || user.isEmployee || user.isAdmin) && (
          <>
            <Divider sx={{ my: 3 }} />
            <Box gap={1} sx={{ display: 'flex', alignItems: 'center', mb: 1.5, justifyContent: 'space-between' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <BookmarksIcon color="secondary" />
                <Typography variant="subtitle1" component="h4" fontWeight="bold" color="text.primary">
                  {t('prompt:promptSourceMaterialData')}
                </Typography>
              </Box>
              {!isPersonalPrompt && canManage && (
                <Box display="flex" alignItems="center" gap={1}>
                  {prompt.ragHidden ? <VisibilityOffOutlined color="error" fontSize="inherit" /> : <VisibilityOutlined color="success" fontSize="inherit" />}
                  <Typography variant="body2">{`${t(prompt.ragHidden ? 'prompt:promptHidden' : 'prompt:promptNotHidden')}`}</Typography>
                </Box>
              )}
            </Box>

            {ragDetails ? (
              <Paper
                sx={{ p: 2, mt: 1.5, backgroundColor: alpha(theme.palette.primary.main, 0.08), ...(!isMobile && { maxHeight: '300px', overflow: 'auto' }) }}
              >
                <Box
                  sx={{
                    flex: 1,
                    overflow: 'auto',
                    mb: 5,
                    flexDirection: 'column',
                    display: 'flex',
                    mt: 1.5,
                    p: 0,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, px: 2, pt: 2 }}>
                    <Typography variant="subtitle1" component="h5" fontWeight="bold" color="text.primary">
                      {ragDetails.metadata.name}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                        {t('rag:fileCountLabel', { count: ragFiles.length })}
                      </Typography>
                      {(ragDetails.userId === user.id || user.isAdmin) && (
                        <Tooltip arrow placement="bottom" title={t('common:edit')} describeChild>
                          <IconButton
                            size="small"
                            color="primary"
                            onClick={() => navigate(`/${routeCourseId ?? 'general'}/userrags?ragIndexId=${ragDetails.id}`)}
                            aria-label={t('accessibility:editSourceMaterial', { name: ragDetails.metadata.name })}
                            data-testid="edit-prompt-source-material"
                          >
                            <EditOutlined fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Box>
                  </Box>

                  <Divider sx={{ mx: 2, mb: 1 }} />

                  {ragFiles.length > 0 ? (
                    <List disablePadding>
                      {orderBy(ragFiles, [(f) => Date.parse(f.createdAt as unknown as string)], ['desc']).map((file) => (
                        <ListItem key={file.id} sx={{ py: 0.75, px: 2 }}>
                          <Box
                            sx={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1.75,
                              p: 1.5,
                              borderRadius: 2,
                              backgroundColor: file.pipelineStage === 'error' || file.error ? (theme) => alpha(theme.palette.error.main, 0.05) : 'transparent',
                            }}
                          >
                            <Box
                              sx={{
                                width: 40,
                                height: 40,
                                borderRadius: 2,
                                flexShrink: 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: '0.65rem',
                                backgroundColor: (theme) => alpha(theme.palette[ragFileBadge(file.filename, file.fileType).palette].main, 0.13),
                                color: (theme) => theme.palette[ragFileBadge(file.filename, file.fileType).palette].main,
                              }}
                            >
                              {ragFileBadge(file.filename, file.fileType).label}
                            </Box>

                            <ListItemText
                              primary={file.filename}
                              slotProps={{
                                primary: { variant: 'body2', sx: { fontWeight: 500 } },
                              }}
                            />
                          </Box>
                        </ListItem>
                      ))}
                    </List>
                  ) : null}
                </Box>
              </Paper>
            ) : rag ? (
              prompt.ragHidden && !canManage ? (
                <InfoBox icon={<VisibilityOffOutlined fontSize="inherit" />} severity="info" sx={{ mt: 1.5 }}>
                  {t('common:hiddenRag')}
                </InfoBox>
              ) : (
                <Box
                  sx={{
                    mb: 5,
                    flexDirection: 'column',
                    display: 'flex',
                    gap: 1,
                    mt: 1.5,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                    p: 2,
                    backgroundColor: alpha(theme.palette.primary.main, 0.08),
                  }}
                >
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: 'text.primary', ...monospaceStyle }}>
                    {rag.metadata.name}
                  </Typography>
                </Box>
              )
            ) : (
              <Paper sx={{ mt: 1.5, backgroundColor: alpha(theme.palette.primary.main, 0.08), ...(!isMobile && { maxHeight: '300px', overflow: 'auto' }) }}>
                <Box
                  sx={{
                    flex: 1,
                    overflow: 'auto',
                    mb: 5,
                    flexDirection: 'column',
                    display: 'flex',
                    mt: 1.5,
                    p: 0,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, px: 2, pt: 2 }}>
                    <Typography variant="body2" color="text.primary">
                      {t('prompt:noRag')}
                    </Typography>
                  </Box>
                </Box>
              </Paper>
            )}
          </>
        )}
        {showCopyPrompt && (
          <CopyPromptMenu prompt={prompt} targets={copyTargets} anchorEl={copyAnchor} onClose={() => setCopyAnchor(null)} onCopied={onCopied} />
        )}
      </Paper>
      <Dialog open={embeddingModalOpen} onClose={() => setEmbeddingModalOpen(false)} fullWidth maxWidth="lg">
        <IconButton
          onClick={() => setEmbeddingModalOpen(false)}
          aria-label={t('common:close')}
          aria-describedby="embedding-modal-title"
          sx={{ position: 'absolute', top: 16, right: 24 }}
        >
          <CloseIcon />
        </IconButton>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} id="embedding-modal-title">
          {t('course:moodleEmbedding')}
        </DialogTitle>
        <DialogContent dividers>
          <CourseEmbedding courseId={courseId} prompt={prompt} />
        </DialogContent>
      </Dialog>
    </>
  )
}

export default PromptPreview
