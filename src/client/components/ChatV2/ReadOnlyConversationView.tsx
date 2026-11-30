import { lazy, Suspense, useRef, useState } from 'react'
import { Alert, Box, Button, Chip, CircularProgress, Typography } from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import { useTranslation } from 'react-i18next'
import { getModelDisplayName, type ValidModelName } from '../../../config'
import { type ConversationMeta, conversationStore } from '../../util/conversations/conversationStore'
import { trackFeatureEvent } from '../../util/featureEvents'
import { enqueueSnackbar } from '../common/Snackbar'
import { conversationTitle, DeleteConversationDialog } from './ConversationList'
import DownloadButton from './DownloadButton'
import EmailButton from './EmailButton'
import type { ClientChatMessage } from './messages'

const Conversation = lazy(() => import('./Conversation'))

/**
 * Why a conversation is read-only: the course chat it belongs to has closed (`closed`: `STUDENT_CLOSED` and not
 * activated), the user no longer has access to the course (`noAccess`: 403), or the course is gone (`notFound`: 404).
 */
export type ReadOnlyReason = 'closed' | 'noAccess' | 'notFound'

type Props = {
  reason: ReadOnlyReason
  conversation: ConversationMeta
  messages: ClientChatMessage[]
  /** The conversation is being read from OPFS. */
  loading: boolean
  /** The course's name: live when the course loads, else the one stored on the conversation. */
  courseLabel: string
  isMobile: boolean
  /** Called before the conversation is deleted: the page should leave it. */
  onDeleted: () => void
}

/**
 * A saved conversation of a course that can no longer be used (plan section 1): its messages, the model it was saved
 * with, why it cannot be continued, and email, download and delete. No chat box.
 */
const ReadOnlyConversationView = ({ reason, conversation, messages, loading, courseLabel, isMobile, onDeleted }: Props) => {
  const { t } = useTranslation()
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean } | null>(null)
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  const latestResponseRef = useRef<HTMLDivElement | null>(null)
  const title = conversationTitle(conversation, t)
  const modelName = conversation.model ? getModelDisplayName(conversation.model as ValidModelName) : null

  const remove = () => {
    // The page leaves the conversation first, so that it never renders a deleted conversation.
    onDeleted()
    conversationStore.delete(conversation.id).then(
      () => trackFeatureEvent({ feature: 'conversation_history', action: 'deleted' }),
      () => enqueueSnackbar(t('conversations:deleteFailed'), { variant: 'error' }),
    )
    setDeleteDialog({ open: false })
  }

  return (
    <Box data-testid="read-only-conversation" sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: isMobile ? 8 : 4, px: isMobile ? 2 : 4 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="h1" variant="h5" sx={{ wordBreak: 'break-word' }}>
          {title}
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {courseLabel}
          </Typography>
          {modelName && <Chip size="small" variant="outlined" label={t('conversations:readOnly.model', { model: modelName })} data-testid="read-only-model" />}
        </Box>
      </Box>

      <Alert severity="info" role="status" data-testid="read-only-reason">
        <Typography variant="body2" fontWeight={600}>
          {t(`conversations:readOnly.${reason}`)}
        </Typography>
        <Typography variant="body2">{t('conversations:readOnly.explanation')}</Typography>
      </Alert>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
        <EmailButton messages={messages} disabled={loading || !messages.length} />
        <DownloadButton messages={messages} disabled={loading || !messages.length} />
        <Button
          ref={deleteButtonRef}
          variant="text"
          color="error"
          startIcon={<DeleteOutlineIcon />}
          onClick={() => setDeleteDialog({ open: true })}
          data-testid="read-only-delete"
        >
          {t('conversations:delete')}
        </Button>
      </Box>

      <Box aria-busy={loading || undefined}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress aria-label={t('conversations:loading')} data-testid="conversation-loading" />
          </Box>
        ) : (
          <Suspense fallback={null}>
            <Conversation
              messages={messages}
              streamingParts={[]}
              isStreaming={false}
              endState="none"
              isMobile={isMobile}
              latestResponseIndex={null}
              latestResponseRef={latestResponseRef}
              readOnly
            />
          </Suspense>
        )}
      </Box>

      {deleteDialog && (
        <DeleteConversationDialog
          open={deleteDialog.open}
          conversation={conversation}
          title={title}
          onConfirm={remove}
          onCancel={() => setDeleteDialog({ open: false })}
          onExited={() => {
            setDeleteDialog(null)
            deleteButtonRef.current?.focus()
          }}
        />
      )}
    </Box>
  )
}

export default ReadOnlyConversationView
