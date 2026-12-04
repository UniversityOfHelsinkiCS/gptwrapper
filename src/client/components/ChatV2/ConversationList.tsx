import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material'
import MoreHorizIcon from '@mui/icons-material/MoreHoriz'
import HelpOutline from '@mui/icons-material/HelpOutline'
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useParams } from 'react-router-dom'
import { getLanguageValue } from '@shared/utils'
import { useConversations } from '../../hooks/useConversations'
import useUserCourses from '../../hooks/useUserCourses'
import { type ConversationMeta, conversationStore, GENERAL_COURSE_ID } from '../../util/conversations/conversationStore'
import { trackFeatureEvent } from '../../util/featureEvents'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import { enqueueSnackbar } from '../common/Snackbar'
import { CONVERSATION_PAGE_SIZE, filterConversations } from './conversationListFilter'
import { CONVERSATION_PARAM } from './useConversationRoute'
import { SectionLabel } from './general/SectionLabel'
import { InfoBox } from '../common/InfoBox'
import { useOpenSettings } from '../../contexts/GlobalSettingsContext'

/** The number of matches is announced once the user has stopped typing in the filter for this long. */
export const FILTER_ANNOUNCE_DELAY_MS = 600

/** The filter field is shown when there are more conversations than this. */
export const CONVERSATION_FILTER_THRESHOLD = 10

/** Longest title a rename accepts. */
const TITLE_MAX = 200

export const conversationHref = (conversation: Pick<ConversationMeta, 'id' | 'courseId'>) =>
  `/${conversation.courseId}?${CONVERSATION_PARAM}=${encodeURIComponent(conversation.id)}`

/** The conversation's title, or "Conversation <date>" for one without a title. */
export const conversationTitle = (conversation: Pick<ConversationMeta, 'title' | 'createdAt'>, t: TFunction) =>
  conversation.title || t('conversations:untitled', { date: new Date(conversation.createdAt), interpolation: { escapeValue: false } })

const menuButtonId = (id: string) => `conversation-menu-button-${id}`

/** Moves focus into the list: to the open conversation, else the first conversation, else the list itself. */
export const focusConversationList = (nav: HTMLElement | null) => {
  if (!nav) return
  const target = nav.querySelector<HTMLElement>('a[aria-current="page"]') ?? nav.querySelector<HTMLElement>('a') ?? nav
  target.focus()
}

export type ConversationListProps = {
  /** The conversation open in the chat (may be an unsaved draft, which is not in the list). */
  openConversationId: string | null
  /** The conversation whose answer is streaming. */
  streamingConversationId: string | null
  /** Called when a conversation is picked from the list (narrow screens close the sidebar), with its shown title. */
  onPick?: (picked: { id: string; title: string }) => void
  /** Called before the open conversation is deleted: the chat should open a new conversation. */
  onOpenConversationDeleted: () => void
  navRef?: RefObject<HTMLElement | null>
}

/** The open dialog. It stays set, with `open: false`, while the dialog closes. */
type DialogState = { type: 'rename' | 'delete'; conversation: ConversationMeta; open: boolean; key: number } | null

/**
 * The saved conversations of all courses, in the open sidebar of the full app (plan section 4). Each row is a link
 * to `/<courseId>?conversation=<id>`, so a conversation of another course opens in its own course.
 */
const ConversationList = ({ openConversationId, streamingConversationId, onPick, onOpenConversationDeleted, navRef }: ConversationListProps) => {
  const { t, i18n } = useTranslation()
  const { courseId } = useParams()
  const currentCourseId = courseId ?? GENERAL_COURSE_ID
  const conversations = useConversations()
  const { courses } = useUserCourses()
  const [filter, setFilter] = useState('')
  const [shown, setShown] = useState(CONVERSATION_PAGE_SIZE)
  const [menu, setMenu] = useState<{ anchor: HTMLElement; conversation: ConversationMeta } | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const ownNavRef = useRef<HTMLElement>(null)
  const nav = navRef ?? ownNavRef
  const headingId = useId()
  const menuId = useId()

  const courseNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const course of courses ?? []) {
      if (course.courseId) names.set(course.courseId, getLanguageValue(course.name, i18n.language))
    }
    return names
  }, [courses, i18n.language])

  const courseLabel = (conversation: ConversationMeta) => {
    if (conversation.courseId === GENERAL_COURSE_ID) return t('chat:generalChat')
    return courseNames.get(conversation.courseId) || conversation.courseName || conversation.courseId
  }

  const titleOf = (conversation: ConversationMeta) => conversationTitle(conversation, t)

  const showFilter = conversations.length > CONVERSATION_FILTER_THRESHOLD
  const query = showFilter ? filter : ''
  const filtered = filterConversations(conversations, query, courseLabel)

  // The filter changes the list, which is not where focus is: screen readers hear the number of matches.
  const matchCount = filtered.length
  useEffect(() => {
    if (!query.trim()) return
    const timer = setTimeout(
      () => announceToScreenReader(matchCount === 0 ? t('conversations:noMatches') : t('conversations:filterResults', { count: matchCount })),
      FILTER_ANNOUNCE_DELAY_MS,
    )
    return () => clearTimeout(timer)
  }, [query, matchCount])

  // Focus goes back to where the user was once a dialog has closed (the dialogs do not restore it themselves, since
  // a deleted row's menu button is gone).
  const focusAfterDialog = useRef<(() => void) | null>(null)
  const openDialog = (type: 'rename' | 'delete', conversation: ConversationMeta) =>
    setDialog((prev) => ({ type, conversation, open: true, key: (prev?.key ?? 0) + 1 }))
  const closeDialog = (focus: () => void) => {
    focusAfterDialog.current = focus
    setDialog((prev) => prev && { ...prev, open: false })
  }
  const focusMenuButton = (id: string) => () => document.getElementById(menuButtonId(id))?.focus()
  const onDialogExited = () => {
    focusAfterDialog.current?.()
    focusAfterDialog.current = null
    setDialog(null)
  }

  const rename = (conversation: ConversationMeta, title: string) => {
    const result = conversationStore.updateMeta(conversation.id, { title })
    if (result === 'storage_full' || result === 'unavailable') enqueueSnackbar(t('conversations:saveFailed'), { variant: 'error' })
    else trackFeatureEvent({ feature: 'conversation_history', action: 'renamed' })
    closeDialog(focusMenuButton(conversation.id))
  }

  const remove = (conversation: ConversationMeta) => {
    // A new conversation is opened first, so that the chat never shows a deleted conversation. The index is written
    // synchronously, in the same render as the navigation.
    if (conversation.id === openConversationId) onOpenConversationDeleted()
    conversationStore.delete(conversation.id).then(
      () => trackFeatureEvent({ feature: 'conversation_history', action: 'deleted' }),
      () => enqueueSnackbar(t('conversations:deleteFailed'), { variant: 'error' }),
    )
    closeDialog(() => focusConversationList(nav.current))
  }

  return (
    // Takes the height left in the sidebar (its content does not count, so the sidebar does not grow with the list). On
    // short screens the list keeps some height and the whole sidebar scrolls instead.
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0', height: 0, minHeight: '12rem' }} data-testid="conversation-list-section">
      <Box sx={{ display: 'flex', alignItems: 'center', pr: 2 }}>
        <SectionLabel id={headingId}>{t('conversations:title')}</SectionLabel>
        <ConversationsInfoButton />
      </Box>
      {showFilter && (
        <Box sx={{ px: 3, pt: 0.5, pb: 1 }}>
          <TextField
            size="small"
            fullWidth
            type="search"
            label={t('conversations:filter')}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            slotProps={{ htmlInput: { 'data-testid': 'conversation-list-filter' } }}
          />
        </Box>
      )}
      <Box
        component="nav"
        ref={nav}
        tabIndex={-1}
        aria-labelledby={headingId}
        data-testid="conversation-list"
        className="scrollable-styled"
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pb: 1, '&:focus-visible': { outline: 'none' } }}
      >
        {conversations.length === 0 ? (
          <Typography sx={{ px: 1, py: 1, fontSize: '0.875rem', color: 'text.secondary' }} data-testid="conversation-list-empty">
            {t('conversations:empty')}
          </Typography>
        ) : filtered.length === 0 ? (
          <Typography sx={{ px: 1, py: 1, fontSize: '0.875rem', color: 'text.secondary' }} data-testid="conversation-list-no-matches">
            {t('conversations:noMatches')}
          </Typography>
        ) : (
          <>
            <Box component="ul" aria-labelledby={headingId} sx={{ listStyle: 'none', mt: 1, p: 0 }}>
              {filtered.slice(0, shown).map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  title={titleOf(conversation)}
                  isOpen={conversation.id === openConversationId}
                  isStreaming={conversation.id === streamingConversationId}
                  menuOpen={menu?.conversation.id === conversation.id}
                  menuId={menuId}
                  onPick={() => {
                    // Only opening another conversation counts, read before opening promotes it to the hot tier.
                    if (conversation.id !== openConversationId) {
                      trackFeatureEvent({
                        feature: 'conversation_history',
                        action: 'opened',
                        tier: conversation.tier,
                        crossCourse: conversation.courseId !== currentCourseId,
                      })
                    }
                    onPick?.({ id: conversation.id, title: titleOf(conversation) })
                  }}
                  onOpenMenu={(anchor) => setMenu({ anchor, conversation })}
                />
              ))}
            </Box>
            {filtered.length > shown && (
              <Button
                size="small"
                variant="text"
                onClick={() => setShown(shown + CONVERSATION_PAGE_SIZE)}
                data-testid="conversation-show-more"
                sx={{ ml: 0.5, textTransform: 'none' }}
              >
                {t('conversations:showMore')}
              </Button>
            )}
          </>
        )}
      </Box>

      <Menu id={menuId} anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            if (menu) openDialog('rename', menu.conversation)
            setMenu(null)
          }}
          data-testid="conversation-rename"
        >
          {t('conversations:rename')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) openDialog('delete', menu.conversation)
            setMenu(null)
          }}
          data-testid="conversation-delete"
        >
          {t('conversations:delete')}
        </MenuItem>
      </Menu>

      {dialog?.type === 'rename' && (
        <RenameDialog
          key={dialog.key}
          open={dialog.open}
          conversation={dialog.conversation}
          title={titleOf(dialog.conversation)}
          onSave={rename}
          onCancel={() => closeDialog(focusMenuButton(dialog.conversation.id))}
          onExited={onDialogExited}
        />
      )}
      {dialog?.type === 'delete' && (
        <DeleteConversationDialog
          key={dialog.key}
          open={dialog.open}
          conversation={dialog.conversation}
          title={titleOf(dialog.conversation)}
          onConfirm={remove}
          onCancel={() => closeDialog(focusMenuButton(dialog.conversation.id))}
          onExited={onDialogExited}
        />
      )}
    </Box>
  )
}

const ConversationsInfoButton = () => {
  const { t } = useTranslation()
  const openSettings = useOpenSettings()
  const [open, setOpen] = useState(false)
  const dialogTitleId = useId()

  return (
    <>
      <IconButton
        size="small"
        onClick={() => setOpen(true)}
        aria-label={[t('common:showInfo'), t('conversations:title')].join(', ')}
        aria-haspopup="dialog"
        data-testid="conversation-info-button"
        // the heading has 24px padding on the right: pulls the icon next to the heading text
        sx={{ color: 'text.secondary', mt: 1, ml: -2.5 }}
      >
        <HelpOutline sx={{ fontSize: 16, color: 'inherit' }} />
      </IconButton>
      <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby={dialogTitleId} maxWidth="xs">
        <DialogTitle id={dialogTitleId}>{t('conversations:title')}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <InfoBox severity="info" icon={<ComputerOutlinedIcon fontSize="small" />}>
            {t('conversations:settings.storedInBrowser')}
          </InfoBox>
          <InfoBox severity="success" icon={<LightbulbOutlinedIcon fontSize="small" />}>
            {t('conversations:infoTip')}
          </InfoBox>
        </DialogContent>
        <DialogActions>
          <Button
            variant="text"
            onClick={() => {
              setOpen(false)
              openSettings('conversations')
            }}
          >
            {t('conversations:manage')}
          </Button>
          <Button onClick={() => setOpen(false)}>{t('common:close')}</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

type RowProps = {
  conversation: ConversationMeta
  title: string
  isOpen: boolean
  isStreaming: boolean
  menuOpen: boolean
  menuId: string
  /** A plain left click on the row's link (one opening a new tab or window is a page load there, not a pick). */
  onPick: () => void
  onOpenMenu: (anchor: HTMLElement) => void
}

const ConversationRow = ({ conversation, title, isOpen, isStreaming, menuOpen, menuId, onPick, onOpenMenu }: RowProps) => {
  const { t } = useTranslation()
  return (
    <Box
      component="li"
      data-testid="conversation-row"
      data-conversation-id={conversation.id}
      sx={{
        display: 'flex',
        alignItems: 'center',
        borderRadius: 1.5,
        backgroundColor: isOpen ? 'action.selected' : 'transparent',
        '&:hover': { backgroundColor: isOpen ? 'action.selected' : 'action.hover' },
        // the menu button shows on hover and focus, and always on touch screens and while its menu is open
        '& .conversation-menu-button': { opacity: menuOpen || isOpen ? 1 : 0 },
        '&:hover .conversation-menu-button, &:focus-within .conversation-menu-button': { opacity: 1 },
        '@media (hover: none)': { '& .conversation-menu-button': { opacity: 1 } },
      }}
    >
      <Box
        component={Link}
        to={conversationHref(conversation)}
        onClick={(event: React.MouseEvent) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          onPick()
        }}
        aria-current={isOpen ? 'page' : undefined}
        data-testid="conversation-link"
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 0.25,
          px: 1,
          py: 0.75,
          borderRadius: 1.5,
          color: 'text.primary',
          textDecoration: 'none',
          fontSize: '0.875rem',
          fontWeight: isOpen ? 600 : 400,
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
        }}
      >
        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {title}
          </Box>
          {isStreaming && (
            <CircularProgress size={12} thickness={5} aria-label={t('conversations:streaming')} data-testid="conversation-streaming" sx={{ flexShrink: 0 }} />
          )}
        </Box>
      </Box>
      <IconButton
        id={menuButtonId(conversation.id)}
        className="conversation-menu-button"
        size="small"
        aria-label={t('conversations:actions', { title, interpolation: { escapeValue: false } })}
        aria-haspopup="menu"
        aria-expanded={menuOpen || undefined}
        aria-controls={menuOpen ? menuId : undefined}
        onClick={(event) => onOpenMenu(event.currentTarget)}
        data-testid="conversation-menu-button"
        sx={{ flexShrink: 0, mr: 0.25 }}
      >
        <MoreHorizIcon fontSize="small" />
      </IconButton>
    </Box>
  )
}

type DialogProps = {
  open: boolean
  conversation: ConversationMeta
  title: string
  onCancel: () => void
  onExited: () => void
}

const RenameDialog = ({
  open,
  conversation,
  title,
  onSave,
  onCancel,
  onExited,
}: DialogProps & { onSave: (conversation: ConversationMeta, title: string) => void }) => {
  const { t } = useTranslation()
  const [value, setValue] = useState(title)
  const trimmed = value.trim()
  const dialogTitleId = useId()

  return (
    <Dialog open={open} onClose={onCancel} disableRestoreFocus aria-labelledby={dialogTitleId} slotProps={{ transition: { onExited } }} fullWidth maxWidth="xs">
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed) onSave(conversation, trimmed)
        }}
      >
        <DialogTitle id={dialogTitleId}>{t('conversations:renameTitle')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label={t('conversations:titleLabel')}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            slotProps={{ htmlInput: { maxLength: TITLE_MAX, 'data-testid': 'conversation-rename-input' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button variant="text" onClick={onCancel}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" variant="contained" disabled={!trimmed} data-testid="conversation-rename-save">
            {t('common:save')}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}

export const DeleteConversationDialog = ({
  open,
  conversation,
  title,
  onConfirm,
  onCancel,
  onExited,
}: DialogProps & { onConfirm: (conversation: ConversationMeta) => void }) => {
  const { t } = useTranslation()
  const dialogTitleId = useId()

  return (
    <Dialog open={open} onClose={onCancel} disableRestoreFocus aria-labelledby={dialogTitleId} slotProps={{ transition: { onExited } }}>
      <DialogTitle id={dialogTitleId}>{t('conversations:deleteTitle')}</DialogTitle>
      <DialogContent>
        <DialogContentText>{t('conversations:deleteMessage', { title, interpolation: { escapeValue: false } })}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button variant="text" onClick={onCancel}>
          {t('common:cancel')}
        </Button>
        <Button variant="contained" color="error" onClick={() => onConfirm(conversation)} data-testid="conversation-delete-confirm">
          {t('conversations:delete')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default ConversationList
