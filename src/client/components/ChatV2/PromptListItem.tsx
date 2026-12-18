import { Box, ListItemButton, ListItemText, Tooltip, useMediaQuery, useTheme } from '@mui/material'
import { useTranslation } from 'react-i18next'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import ScheduleIcon from '@mui/icons-material/Schedule'
import { isPromptDraft, isPromptScheduled } from '@shared/prompt'
import type { Prompt as PromptType } from '../../types'
import { focusIndicatorStyle, requestFocusAfterNavigate } from '../../util/accessibility'
import { BlueButton } from './general/Buttons'
import { formatPublishAt } from './util'

/** Id of a prompt's row button, e.g. to return focus to it */
export const promptRowId = (prompt: Pick<PromptType, 'id'>) => `prompt-row-${prompt.id}`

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
        id={promptRowId(prompt)}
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
