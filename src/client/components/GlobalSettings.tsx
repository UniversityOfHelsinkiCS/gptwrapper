import { Dialog, DialogTitle, DialogContent, Box, FormControl, Typography, IconButton, Divider } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Close } from '@mui/icons-material'
import { BlueButton } from './ChatV2/general/Buttons'
import { usePreferencesUpdateMutation } from '../hooks/usePreferencesUpdateMutation'
import useCurrentUser from '../hooks/useCurrentUser'
import { UserPreferences } from '../../shared/user'
import { enqueueSnackbar } from './common/Snackbar'
import { useEffect, useRef, useState } from 'react'

import { SendPreferenceConfigurator } from './Settings/SendPreferenceConfigurator'
import { NewConversationConfirmConfigurator } from './Settings/NewConversationConfirmConfigurator'
import { CollapsedSidebarConfigurator } from './Settings/CollapsedSidebarConfigurator'
import { DarkModeConfigurator } from './Settings/DarkModeConfigurator'
import { ConversationsSettings } from './Settings/ConversationsSettings'
import { useIsEmbedded } from '../contexts/EmbeddedContext'
import type { SettingsSection } from '../contexts/GlobalSettingsContext'

export const GlobalSettings = ({ open, setOpen, section }: { open: boolean; setOpen: (open: boolean) => void; section?: SettingsSection }) => {
  const { user, isLoading } = useCurrentUser()
  const isEmbedded = useIsEmbedded()
  const conversationsHeading = useRef<HTMLElement>(null)
  // Opened at a section ("Manage conversations"): scroll to it and move the focus there once the dialog is in.
  const focusSection = () => {
    if (section !== 'conversations') return
    conversationsHeading.current?.scrollIntoView({ block: 'start' })
    conversationsHeading.current?.focus()
  }
  const preferenceUpdate = usePreferencesUpdateMutation()

  const { t } = useTranslation()

  const [sendShortcutMode, setSendShortcutMode] = useState<UserPreferences['sendShortcutMode']>('shift+enter')
  const [skipNewConversationConfirm, setSkipNewConversationConfirm] = useState<UserPreferences['skipNewConversationConfirm']>(false)
  const [collapsedSidebarDefault, setCollapsedSidebarDefault] = useState<UserPreferences['collapsedSidebarDefault']>(false)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const preferenceUpdates: UserPreferences = {
      sendShortcutMode,
      collapsedSidebarDefault,
      skipNewConversationConfirm,
    }

    setOpen(false)
    enqueueSnackbar(t('preferences:success'), { variant: 'success' })
    await preferenceUpdate.mutateAsync(preferenceUpdates)
  }

  useEffect(() => {
    setSendShortcutMode(user?.preferences?.sendShortcutMode)
    setSkipNewConversationConfirm(user?.preferences?.skipNewConversationConfirm)
    setCollapsedSidebarDefault(user?.preferences?.collapsedSidebarDefault)
  }, [user])

  if (isLoading) {
    return (
      <Dialog fullWidth open={open} onClose={() => setOpen(false)}>
        <DialogTitle sx={{ py: 2.5 }}>{t('globalSettings:title')}</DialogTitle>
        <DialogContent>{t('loading')}</DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog fullWidth open={open} onClose={() => setOpen(false)} slotProps={{ transition: { onEntered: focusSection } }}>
      <DialogTitle sx={{ py: 2.5, pr: 10 }}>{t('globalSettings:title')}</DialogTitle>
      <IconButton
        data-testid="close-global-settings"
        onClick={() => setOpen(false)}
        aria-label={t('common:close')}
        sx={{ position: 'absolute', top: 16, right: 24 }}
      >
        <Close />
      </IconButton>
      <Divider />
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <FormControl sx={{ display: 'flex', flexDirection: 'column', gap: 5, p: { xs: 1, md: 3 } }}>
            <Box>
              <Typography fontWeight="bold" mb={1}>
                {t('settings:newConversation')}
              </Typography>
              <NewConversationConfirmConfigurator
                label={t('settings:newConversationToggle')}
                value={skipNewConversationConfirm!}
                setValue={setSkipNewConversationConfirm}
                context="settings"
              />
            </Box>

            <Divider />

            <Box>
              <Typography fontWeight="bold" mb={1}>
                {t('settings:sidebar')}
              </Typography>
              <CollapsedSidebarConfigurator label={t('settings:sidebarSettings')} value={collapsedSidebarDefault!} setValue={setCollapsedSidebarDefault} />
            </Box>

            <Divider />

            <Box>
              <Typography fontWeight="bold" mb={1}>
                {t('settings:appearance')}
              </Typography>
              <DarkModeConfigurator label={t('settings:darkModeToggle')} />
            </Box>

            <Divider />

            <Box>
              <Typography fontWeight="bold" mb={1}>
                {t('settings:sendMode')}
              </Typography>
              <SendPreferenceConfigurator
                value={sendShortcutMode!}
                onChange={(event) => setSendShortcutMode(event.target.value as UserPreferences['sendShortcutMode'])}
              />
            </Box>
          </FormControl>

          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <BlueButton type="submit" data-testid="submit-send-preference">
              {t('common:save')}
            </BlueButton>
          </Box>
        </form>

        {/* Not part of the form: these act right away (after a confirmation). Embedded mode keeps no conversation history. */}
        {!isEmbedded && (
          <>
            <Divider sx={{ mt: 3 }} />
            <Box sx={{ p: { xs: 1, md: 3 } }}>
              <ConversationsSettings headingRef={conversationsHeading} />
            </Box>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
