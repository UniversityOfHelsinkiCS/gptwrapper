import { Alert, Button } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { useOpenSettings } from '../../contexts/GlobalSettingsContext'
import { useConversationStorageFull } from '../../hooks/useConversations'

/**
 * Shown above the chat box while the conversation store cannot save because the storage is full. The conversation
 * keeps working in memory; the warning goes away by itself once a later save succeeds.
 */
const ConversationStorageWarning = () => {
  const { t } = useTranslation()
  const storageFull = useConversationStorageFull()
  const openSettings = useOpenSettings()

  if (!storageFull) return null

  return (
    <Alert
      severity="warning"
      sx={{ my: '0.2rem' }}
      data-testid="conversation-storage-full"
      action={
        <Button color="inherit" size="small" onClick={() => openSettings('conversations')} data-testid="conversation-storage-manage">
          {t('conversations:manage')}
        </Button>
      }
    >
      {t('conversations:storageFull')}
    </Alert>
  )
}

export default ConversationStorageWarning
