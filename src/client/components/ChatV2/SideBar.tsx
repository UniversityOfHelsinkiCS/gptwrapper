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
import ConversationList, { type ConversationListProps, focusConversationList } from './ConversationList'
import HistoryIcon from '@mui/icons-material/History'

const SideBar = ({
  open,
  setOpen,
  user,
  handleReset,
  messages,
  autoFocus = false,
  conversations,
  readOnly = false,
}: {
  open: boolean
  autoFocus?: boolean
  setOpen: React.Dispatch<React.SetStateAction<boolean>>
  user?: User | null
  handleReset: () => void
  messages: ClientChatMessage[]
  /** The conversation list (full app only; embedded mode has no history). */
  conversations?: Omit<ConversationListProps, 'navRef'>
  /** A read-only conversation is open: no prompt or source material to pick. */
  readOnly?: boolean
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
  const conversationListRef = useRef<HTMLElement>(null)
  // The collapsed sidebar's Conversations button opens the sidebar with focus in the list.
  const focusListOnOpenRef = useRef(false)
  const openToConversations = () => {
    focusListOnOpenRef.current = true
    toggle()
  }

  useEffect(() => {
    if (autoFocus) closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    if (prevOpenRef.current === open) return
    prevOpenRef.current = open
    if (!toggledHereRef.current) return
    toggledHereRef.current = false
    const focusList = focusListOnOpenRef.current
    focusListOnOpenRef.current = false
    if (open && focusList && conversationListRef.current) {
      focusConversationList(conversationListRef.current)
    } else if (open) {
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
            {conversations && (
              <Tooltip arrow placement="right" title={t('conversations:title')}>
                <TextButton onClick={openToConversations} data-testid="conversations-open-button">
                  <HistoryIcon fontSize="small" />
                </TextButton>
              </Tooltip>
            )}
            <EmailButton messages={messages} disabled={!messages.length} collapsed />
            {user?.isAdmin && <DownloadButton messages={messages} disabled={!messages.length} collapsed />}
            <MyFilesButton user={user} collapsed />
          </Box>
        ) : (
          // Only the conversation list scrolls; the top and the bottom buttons stay in place. On short screens the whole
          // sidebar scrolls: the close button is placed in this box so that it scrolls with the rest and is never
          // covered by the New conversation button (it reaches over the padding of narrow screens to the edge).
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, position: 'relative' }}>
            <Box
              sx={{
                position: 'absolute',
                right: { xs: '-1.5rem', md: 0 },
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

            {!readOnly && (
              <>
                <Divider />
                <ChatConsole user={user} />
              </>
            )}

            {conversations && (
              <>
                <Divider />
                <ConversationList {...conversations} navRef={conversationListRef} />
              </>
            )}
          </Box>
        )}
        {open && (
          <Box sx={{ flexShrink: 0 }}>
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
