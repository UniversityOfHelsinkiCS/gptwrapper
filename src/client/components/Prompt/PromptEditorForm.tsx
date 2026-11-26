import {
  Box,
  Switch,
  Collapse,
  Divider,
  FormControl,
  FormControlLabel,
  ListSubheader,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  Typography,
  IconButton,
  Paper,
} from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { useTranslation } from 'react-i18next'
import RagMessageEditor from './RagMessageEditor'
import { ToolsSection } from './ToolsSection'
import { ClearOutlined, VisibilityOutlined, VisibilityOffOutlined } from '@mui/icons-material'
import PsychologyIcon from '@mui/icons-material/Psychology'
import EditNoteIcon from '@mui/icons-material/EditNote'
import BookmarksIcon from '@mui/icons-material/Bookmarks'
import { usePromptEditorForm } from './context'
import { monospaceStyle } from '../../theme'
import { useId, useState } from 'react'
import { useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material'
import { useParams } from 'react-router-dom'
import useCurrentUser from '../../hooks/useCurrentUser'
import { isPromptTextTooLong, PROMPT_TEXT_MAX_LENGTH } from '@shared/prompt'
import useCourse from '../../hooks/useCourse'
import CloseIcon from '@mui/icons-material/Close'
import { RagDetails } from '../Rag/RagModal'
import { RagCreator } from '../Rag//RagCreator'
import ExpandMore from '@mui/icons-material/ExpandMore'
import { switchFocusIndicatorStyle } from 'src/client/util/accessibility'

const PromptTextHelper = ({ text }: { text: string }) => {
  const { t } = useTranslation()

  return (
    <Box component="span" display="flex" justifyContent="space-between" gap={2}>
      <span>{isPromptTextTooLong(text) ? t('prompt:textTooLong', { max: PROMPT_TEXT_MAX_LENGTH }) : ''}</span>
      <Box component="span" aria-live="polite" sx={{ whiteSpace: 'nowrap' }}>
        {text.length} / {PROMPT_TEXT_MAX_LENGTH}
      </Box>
    </Box>
  )
}

const promptTextLimitProps = (text: string) => ({
  error: isPromptTextTooLong(text),
  helperText: <PromptTextHelper text={text} />,
})

const BasicInfoSection = () => {
  const { form, setForm, type, nameTaken } = usePromptEditorForm()
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const { courseId } = useParams()
  const { data: chatInstance } = useCourse(courseId)
  const courseResponsibilities = chatInstance?.responsibilities || []

  const promptCreator = courseResponsibilities.find((u) => u.user.id === form.userId)

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={1} mb={1}>
        <EditNoteIcon color="secondary" />
        <Typography variant="subtitle1" component="h3" fontWeight="bold" color="text.primary">
          {t('prompt:promptBasicInfo')}
        </Typography>
      </Box>
      {promptCreator?.user.first_names && promptCreator?.user.last_name && (form.userId === user?.id || user?.isAdmin) && (
        <Box display="flex" gap={1} mt={3} flexDirection="row" alignItems="center" justifyContent="space-between">
          <Typography variant="body1">
            {t('prompt:creatorName', { firstNames: promptCreator?.user.first_names.split(' ')[0], lastName: promptCreator?.user.last_name })}
          </Typography>
        </Box>
      )}
      <Box mb={3}>
        <Typography variant="subtitle1" component="h4" mb={1} fontWeight="bold">
          {t('prompt:name')}
        </Typography>
        <TextField
          required
          label={t('common:promptName')}
          variant="filled"
          slotProps={{
            htmlInput: {
              'data-testid': 'prompt-name-input',
              minLength: 3,
              maxLength: 100,
            },
            inputLabel: {
              sx: visuallyHidden,
            },
          }}
          autoFocus
          value={form.name}
          onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
          fullWidth
          error={form.name.length < 3 || !!nameTaken}
          helperText={form.name.length < 3 ? t('prompt:tooShort') : nameTaken ? t('prompt:nameTaken') : ''}
        />
      </Box>
      <Box>
        <Typography variant="subtitle1" component="h4" mb={1} fontWeight="bold">
          {t('prompt:promptDescription')}
        </Typography>
        <TextField
          variant="filled"
          aria-atomic="true"
          slotProps={{
            htmlInput: {
              'data-testid': 'student-instructions-input',
            },
            inputLabel: {
              sx: visuallyHidden,
            },
          }}
          label={t('prompt:promptDescription')}
          value={form.userInstructions}
          onChange={(e) => setForm((prev) => ({ ...prev, userInstructions: e.target.value }))}
          {...promptTextLimitProps(form.userInstructions)}
          fullWidth
          multiline
          minRows={type === 'PERSONAL' ? 1 : 4}
          maxRows={48}
        />
      </Box>
    </Box>
  )
}

const ModelSettingsSection = ({ hideVisibilityToggle = false }: { hideVisibilityToggle?: boolean }) => {
  const { form, setForm, type } = usePromptEditorForm()
  const { t } = useTranslation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const headingId = useId()
  const visibilityLabelId = useId()

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={1} mb={1}>
        <PsychologyIcon color="secondary" />
        <Typography id={headingId} variant="subtitle1" component="h4" fontWeight="bold" color="text.primary">
          {t('prompt:promptModelSettings')}
        </Typography>
        {type !== 'PERSONAL' && !hideVisibilityToggle && (
          <FormControlLabel
            sx={{ ml: 'auto' }}
            control={
              <Switch
                checked={!form.hidden}
                onChange={(e) => setForm((prev) => ({ ...prev, hidden: !e.target.checked }))}
                slotProps={{ input: { 'aria-labelledby': `${headingId} ${visibilityLabelId}` } }}
                sx={{ ...switchFocusIndicatorStyle }}
              />
            }
            label={
              <Box display="flex" alignItems="center" gap={1}>
                <span id={visibilityLabelId}>{t('prompt:showForStudents')}</span>
                {form.hidden ? <VisibilityOffOutlined fontSize="small" color="error" /> : <VisibilityOutlined fontSize="small" color="success" />}
              </Box>
            }
          />
        )}
      </Box>

      <Box>
        <TextField
          variant="filled"
          label={t('prompt:promptModelSettings')}
          aria-atomic="true"
          sx={{ '& textarea': monospaceStyle }}
          slotProps={{
            htmlInput: {
              'data-testid': 'system-message-input',
            },
            inputLabel: {
              sx: visuallyHidden,
            },
          }}
          placeholder={t('prompt:systemMessagePlaceholder')}
          value={form.systemMessage}
          onChange={(e) => setForm((prev) => ({ ...prev, systemMessage: e.target.value }))}
          {...promptTextLimitProps(form.systemMessage)}
          fullWidth
          multiline
          minRows={8}
          maxRows={isMobile ? 48 : 12}
        />
      </Box>
    </Box>
  )
}

const RagSettingsSection = () => {
  const { form, setForm, ragIndices, userRagIndices, type } = usePromptEditorForm()
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const [open, setOpen] = useState(false)
  const [selectedIndexId, setSelectedIndexId] = useState<number | null>(null)
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null)
  const [newRags, setNewRags] = useState<number[]>([])
  const hasSelectedRagIndex =
    form.ragIndexId != null && !!(ragIndices?.some((index) => index.id === form.ragIndexId) || userRagIndices?.some((index) => index.id === form.ragIndexId))
  const visibilityLabelId = useId()
  const selectedIndexName = (ragIndices?.find((i) => i.id === selectedIndexId) ?? userRagIndices?.find((i) => i.id === selectedIndexId))?.metadata.name

  const canAccessSourceMaterials = user?.isEmployee || user?.isAdmin || user?.iamGroups.includes('grp-currechat-teachers')

  const handleBack = () => {
    setSelectedIndexId(null)
    setSelectedFileId(null)
  }

  if (!canAccessSourceMaterials) return null

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={1} mb={3}>
        <BookmarksIcon color="secondary" />
        <Typography variant="subtitle1" component="h4" fontWeight="bold" color="text.primary">
          {t('prompt:promptSourceMaterialData')}
        </Typography>
      </Box>
      <Box mb={3}>
        <Box display="flex" alignItems="center" flexWrap="wrap" columnGap={2}>
          <Typography id="rag-in-use-label" variant="overline" component="h5" fontWeight="bold" my={1}>
            {t('prompt:ragInUse')}
          </Typography>
          {type !== 'PERSONAL' && (
            <FormControlLabel
              sx={{ ml: 'auto', mr: 0 }}
              control={
                <Switch
                  checked={!form.ragHidden}
                  onChange={(e) => setForm((prev) => ({ ...prev, ragHidden: !e.target.checked }))}
                  slotProps={{ input: { 'aria-labelledby': `rag-in-use-label ${visibilityLabelId}` } }}
                  sx={{ ...switchFocusIndicatorStyle }}
                />
              }
              label={
                <Box display="flex" alignItems="center" gap={1}>
                  <span id={visibilityLabelId}>{t('prompt:showForStudents')}</span>
                  {form.ragHidden ? <VisibilityOffOutlined fontSize="small" color="error" /> : <VisibilityOutlined fontSize="small" color="success" />}
                </Box>
              }
            />
          )}
        </Box>
        <Box display="flex" justifyContent="space-around" alignItems="center" flexDirection="column" gap={2}>
          <FormControl fullWidth>
            <Select
              data-testid="rag-select"
              labelId="rag-in-use-label"
              value={hasSelectedRagIndex ? form.ragIndexId : ''}
              onChange={(e) => {
                setForm((prev) => ({
                  ...prev,
                  ragIndexId: e.target.value ? Number(e.target.value) : null,
                }))
                setSelectedIndexId(null)
                setOpen(false)
                if (newRags.includes(Number(e.target.value))) {
                  setSelectedIndexId(Number(e.target.value))
                }
              }}
              displayEmpty
              renderValue={(value) => {
                if (String(value) === '') {
                  return <em>{t('prompt:noSourceMaterials')}</em>
                }
                const numValue = Number(value)
                const selected = ragIndices?.find((i) => i.id === numValue) ?? userRagIndices?.find((i) => i.id === numValue)
                return selected ? selected.metadata.name : ''
              }}
            >
              <MenuItem value="" data-testid="no-source-materials">
                <em>{t('prompt:noSourceMaterials')}</em>
                <ClearOutlined sx={{ ml: 1 }} />
              </MenuItem>
              {!!ragIndices?.length && (
                <ListSubheader id="course-source-materials-heading" sx={{ mt: 1, mb: 1 }}>
                  {t('course:sourceMaterials')}
                </ListSubheader>
              )}
              {ragIndices?.map((index) => (
                <MenuItem
                  key={index.id}
                  value={index.id}
                  data-testid={`source-material-${index.metadata.name}`}
                  aria-describedby="course-source-materials-heading"
                >
                  {index.metadata.name}
                </MenuItem>
              ))}
              {!!userRagIndices?.length && (
                <ListSubheader id="user-source-materials-heading" sx={{ mt: 1, mb: 1 }}>
                  {t('course:userSourceMaterials')}
                </ListSubheader>
              )}
              {userRagIndices?.map((index) => (
                <MenuItem
                  key={index.id}
                  value={index.id}
                  data-testid={`source-material-${index.metadata.name}`}
                  aria-describedby="user-source-materials-heading"
                >
                  {index.metadata.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Box display="flex" justifyContent="flex-start" width="100%" sx={{ ml: 1.5 }}>
            <RagCreator
              onCreated={(indexId) => {
                setSelectedIndexId(indexId)
                setForm((prev) => ({ ...prev, ragIndexId: indexId }))
                setNewRags((prev) => [...prev, indexId])
                setOpen(true)
              }}
            />
          </Box>
        </Box>
      </Box>
      {selectedIndexId && (
        <Paper
          variant="outlined"
          sx={{
            p: 2,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            cursor: 'pointer',
            position: 'relative',
            pr: 7,
          }}
          onClick={() => setOpen(true)}
        >
          <IconButton
            data-testid={!open ? 'edit-new-rag-button' : 'close-new-rag-details-button'}
            onClick={(e) => {
              e.stopPropagation()
              setOpen(!open)
            }}
            aria-label={
              !open
                ? t('accessibility:editSourceMaterial', { name: selectedIndexName })
                : t('accessibility:closeSourceMaterialEditing', { name: selectedIndexName })
            }
            aria-expanded={open}
            sx={{ position: 'absolute', top: 8, right: 8 }}
          >
            {!open ? <ExpandMore /> : <CloseIcon />}
          </IconButton>
          <Box flex={1}>
            {!open ? (
              <>
                <Typography fontWeight="bold">{selectedIndexName}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {t('rag:continueEditing')}
                </Typography>
              </>
            ) : (
              <RagDetails
                selectedIndexId={selectedIndexId}
                onBack={handleBack}
                onSelectFile={setSelectedFileId}
                selectedFileId={selectedFileId}
                ragModal={false}
              />
            )}
          </Box>
        </Paper>
      )}

      <Collapse in={!!form.ragIndexId}>
        <Box>
          <Box display="flex" alignItems="center" gap={1}>
            <Typography variant="overline" component="h5" fontWeight="bold" my={1}>
              {t('prompt:modelSourceMaterialInstructions')}
            </Typography>
            <Tooltip placement="right" title={t('prompt:promptHidden')} describeChild>
              <Box component="span" role="img" tabIndex={0} aria-label={t('prompt:promptHidden')} sx={{ mr: 1 }}>
                <VisibilityOffOutlined fontSize="small" color="error" />
              </Box>
            </Tooltip>
          </Box>

          <RagMessageEditor
            selectedMessages={form.ragSystemMessages}
            onAddMessage={(text) =>
              setForm((prev) => {
                if (prev.ragSystemMessages.includes(text)) return prev

                return {
                  ...prev,
                  ragSystemMessages: [...prev.ragSystemMessages, text],
                }
              })
            }
            onRemoveMessage={(text) =>
              setForm((prev) => ({
                ...prev,
                ragSystemMessages: prev.ragSystemMessages.filter((message) => message !== text),
              }))
            }
          />
        </Box>
      </Collapse>
    </Box>
  )
}

export const PromptEditorForm = ({
  hideRagSettings = false,
  hideVisibilityToggle = false,
  hideTools = false,
}: { hideRagSettings?: boolean; hideVisibilityToggle?: boolean; hideTools?: boolean } = {}) => (
  <Box>
    <BasicInfoSection />
    <Divider sx={{ my: 3 }} />
    <ModelSettingsSection hideVisibilityToggle={hideVisibilityToggle} />
    <Divider sx={{ my: 3 }} />
    {!hideRagSettings && (
      <>
        <RagSettingsSection />
        <Divider sx={{ my: 3 }} />
      </>
    )}
    {/* Has its own divider, since it renders nothing when there are no tools to show */}
    {!hideTools && <ToolsSection />}
  </Box>
)
