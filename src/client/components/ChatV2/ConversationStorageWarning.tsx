import { useEffect } from 'react'
import { Alert, Button } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { useOpenSettings } from '../../contexts/GlobalSettingsContext'
import { useConversationStorageFull } from '../../hooks/useConversations'
import { trackFeatureEvent } from '../../util/featureEvents'

/** `storage_full` is recorded once per page load, the first time the warning shows. */
let storageFullTracked = false

/**
 * Shown above the chat box while the conversation store cannot save because the storage is full. The conversation
 * keeps working in memory; the warning goes away by itself once a later save succeeds.
 */
const ConversationStorageWarning = () => {
  const { t } = useTranslation()
  const storageFull = useConversationStorageFull()
  const openSettings = useOpenSettings()

  useEffect(() => {
    if (!storageFull || storageFullTracked) return
    storageFullTracked = true
    trackFeatureEvent({ feature: 'conversation_history', action: 'storage_full' })
  }, [storageFull])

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
