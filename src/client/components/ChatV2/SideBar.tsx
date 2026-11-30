import { useEffect, useRef } from 'react'
import { Box, Button, Divider, Tooltip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import type { ClientChatMessage } from './messages'
import type { User } from '../../types'
import { TextButton } from './general/Buttons'
import MapsUgcIcon from '@mui/icons-material/MapsUgc'
import sidebarClose from '../../assets/sidebar-close.svg'
import sidebarOpen from '../../assets/sidebar-open.svg'
import EmailButton from './EmailButton'
import DownloadButton from './DownloadButton'
import MyFilesButton from '../MyFiles/MyFilesButton'
import { HYLogo } from './general/HYLogo'

import Footer from '../Footer'
import { CustomIcon } from './general/CustomIcon'
import ChatConsole from './ChatConsole'
import { useIsEmbedded } from '../../contexts/EmbeddedContext'

const SideBar = ({
  open,
  setOpen,
  user,
  handleReset,
  messages,
  autoFocus = false,
}: {
  open: boolean
  autoFocus?: boolean
  setOpen: React.Dispatch<React.SetStateAction<boolean>>
  user?: User | null
  handleReset: () => void
  messages: ClientChatMessage[]
}) => {
  const { t } = useTranslation()
  // New conversation opens a confirmation dialog only in embedded mode, unless the user has opted out of it
  const isEmbeddedMode = useIsEmbedded()
  const resetPopup = isEmbeddedMode && !user?.preferences?.skipNewConversationConfirm ? 'dialog' : undefined
  const openButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const prevOpenRef = useRef(open)
  // Focus follows the sidebar's own open and close buttons, not other changes (opening a file collapses the sidebar).
  const toggledHereRef = useRef(false)
  const toggle = () => {
    toggledHereRef.current = true
    setOpen((prev) => !prev)
  }

  useEffect(() => {
    if (autoFocus) closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    if (prevOpenRef.current === open) return
    prevOpenRef.current = open
    if (!toggledHereRef.current) return
    toggledHereRef.current = false
    if (open) {
      closeButtonRef.current?.focus()
    } else {
      openButtonRef.current?.focus()
    }
  }, [open])

  return (
    <Box
      component="aside"
      aria-label={t('sidebar:landmark')}
      sx={{
        position: 'sticky',
        top: 0,
        // dvh keeps the bottom buttons above mobile browser toolbars
        height: '100dvh',
        bgcolor: 'background.paper',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          pt: 3,
          height: '100%',
          // min() keeps the open sidebar and its close button inside narrow viewports (WCAG 1.4.10)
          width: !open ? 'var(--sidebar-width-collapsed)' : 'min(var(--sidebar-width), 100vw)',
          borderRight: '1px solid',
          borderRightColor: 'divider',
          zIndex: 999,
          // embedded chat narrows the collapsed sidebar and its buttons with this variable
          ...(!open && { '& .MuiButton-root': { px: 'var(--sidebar-collapsed-button-padding, .8rem)' } }),
          ...(open && { pr: { xs: '1.5rem', md: 0 } }),
        }}
        className="scrollable-styled"
      >
        {!open ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'center' }}>
            <Tooltip arrow placement="right" title={t('sidebar:open')}>
              <TextButton ref={openButtonRef} onClick={toggle}>
                <CustomIcon src={sidebarOpen} alt={t('sidebar:open')} />
              </TextButton>
            </Tooltip>
            <Tooltip arrow placement="right" title={t('sidebar:chatNew')}>
              <TextButton onClick={handleReset} aria-haspopup={resetPopup} data-testid="new-conversation-button">
                <MapsUgcIcon fontSize="small" />
              </TextButton>
            </Tooltip>
            <EmailButton messages={messages} disabled={!messages.length} collapsed />
            {user?.isAdmin && <DownloadButton messages={messages} disabled={!messages.length} collapsed />}
            <MyFilesButton user={user} collapsed />
          </Box>
        ) : (
          <Box>
            <Box
              sx={{
                position: 'absolute',
                right: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                color: 'text.secondary',
                '& .chevron': {
                  opacity: 1,
                },
              }}
            >
              <Tooltip arrow placement="right" title={t('sidebar:close')}>
                <TextButton ref={closeButtonRef} onClick={toggle} sx={{ mr: 1 }} data-testid="left-panel-close">
                  <CustomIcon src={sidebarClose} alt={t('sidebar:close')} />
                </TextButton>
              </Tooltip>
            </Box>

            <Box sx={{ px: 3, mb: 1, display: 'flex', gap: 1, alignItems: 'center' }}>
              <HYLogo sx={{ width: 36, height: 36, color: 'text.primary', flexShrink: 0 }} />
              <Typography fontWeight="bold" color="textPrimary">
                {t('appName').toUpperCase()}
              </Typography>
            </Box>

            <Box sx={{ px: 3, py: 2 }}>
              <Button
                fullWidth
                variant="contained"
                disableElevation
                startIcon={<MapsUgcIcon />}
                onClick={handleReset}
                aria-haspopup={resetPopup}
                data-testid="new-conversation-button"
              >
                {t('sidebar:chatNew')}
              </Button>
            </Box>

            <Divider />

            <ChatConsole user={user} />
          </Box>
        )}
        {open && (
          <Box>
            <Divider />
            <Box sx={{ px: 3, py: 1 }}>
              <EmailButton messages={messages} disabled={!messages.length} />
              <DownloadButton messages={messages} disabled={!messages.length} />
              <MyFilesButton user={user} />
            </Box>
            <Divider />
            <Box px={3} py={2}>
              <Footer />
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}

export default SideBar
