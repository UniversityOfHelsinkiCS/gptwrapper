import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import DownloadIcon from '@mui/icons-material/Download'
import { getLanguageValue } from '@shared/utils'
import { useConversations } from '../../hooks/useConversations'
import useUserCourses from '../../hooks/useUserCourses'
import { conversationStore } from '../../util/conversations/conversationStore'
import { exportConversationsZip } from '../../util/conversations/exportConversationsZip'
import { saveBlob } from '../../util/myFiles/download'
import { formatBytes } from '../../util/formatBytes'
import { trackFeatureEvent } from '../../util/featureEvents'
import { enqueueSnackbar } from '../common/Snackbar'

const DAY_MS = 24 * 60 * 60 * 1000

/** The choices of "Delete conversations older than", in days. */
export const DELETE_OLDER_THAN_DAYS = [30, 90, 365] as const
type OlderThanDays = (typeof DELETE_OLDER_THAN_DAYS)[number]

type Pending = { type: 'olderThan'; days: OlderThanDays; ids: string[] } | { type: 'all'; ids: string[] }

/** `navigator.storage.estimate()`, or null where the browser has none or it fails. */
const estimateStorage = async (): Promise<StorageEstimate | null> => {
  try {
    return (await navigator.storage?.estimate?.()) ?? null
  } catch {
    return null
  }
}

/**
 * The "Conversations" section of the settings dialog (full app only): where the conversations are kept, how much
 * storage they use, and deleting them in bulk. Nothing here deletes without a confirmation.
 */
export const ConversationsSettings = ({ headingRef }: { headingRef?: React.Ref<HTMLElement> }) => {
  const { t, i18n } = useTranslation()
  const conversations = useConversations()
  const { courses } = useUserCourses()
  const [downloading, setDownloading] = useState(false)
  const [days, setDays] = useState<OlderThanDays>(DELETE_OLDER_THAN_DAYS[0])
  const [pending, setPending] = useState<Pending | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null)
  const headingId = useId()
  const olderThanId = useId()
  const dialogTitleId = useId()
  const dialogTextId = useId()
  const olderThanButton = useRef<HTMLButtonElement>(null)
  const allButton = useRef<HTMLButtonElement>(null)
  const ownHeading = useRef<HTMLElement | null>(null)
  // Where the focus goes once the dialog has closed: the button that opened it, or the heading after deleting
  // (the button may then be disabled).
  const focusAfterDialog = useRef<(() => void) | null>(null)

  const refreshEstimate = useCallback(async () => setEstimate(await estimateStorage()), [])
  useEffect(() => {
    void refreshEstimate()
  }, [refreshEstimate])

  const courseNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const course of courses ?? []) {
      if (course.courseId) names.set(course.courseId, getLanguageValue(course.name, i18n.language))
    }
    return names
  }, [courses, i18n.language])

  const download = async () => {
    setDownloading(true)
    try {
      const { blob, fileName, failed } = await exportConversationsZip({ t, courseName: (courseId) => courseNames.get(courseId) })
      saveBlob(blob, fileName)
      trackFeatureEvent({ feature: 'conversation_history', action: 'exported_zip' })
      if (failed.length > 0) {
        enqueueSnackbar(t('conversations:settings.downloadPartial', { count: failed.length, titles: failed.map((entry) => entry.title).join(', ') }), {
          variant: 'warning',
        })
      }
    } catch {
      enqueueSnackbar(t('conversations:settings.downloadFailed'), { variant: 'error' })
    } finally {
      setDownloading(false)
    }
  }

  const cutoff = Date.now() - days * DAY_MS
  const olderIds = conversations.filter((conversation) => conversation.updatedAt < cutoff).map((conversation) => conversation.id)

  const confirm = (next: Pending) => {
    setPending(next)
    setDialogOpen(true)
  }
  const closeDialog = (focus: () => void) => {
    focusAfterDialog.current = focus
    setDialogOpen(false)
  }
  const onDialogExited = () => {
    focusAfterDialog.current?.()
    focusAfterDialog.current = null
    setPending(null)
  }
  const triggerOf = (target: Pending) => (target.type === 'all' ? allButton : olderThanButton)

  const remove = (target: Pending) => {
    // Hot conversations leave the index synchronously; the chat opens a new conversation if the open one was among them.
    conversationStore
      .deleteMany(target.ids)
      .then(
        () => {
          enqueueSnackbar(t('conversations:settings.deleted', { count: target.ids.length }), { variant: 'success' })
          trackFeatureEvent({ feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: target.type === 'all' ? 'all' : target.days })
        },
        () => enqueueSnackbar(t('conversations:settings.deleteFailed'), { variant: 'error' }),
      )
      .finally(() => void refreshEstimate())
    closeDialog(() => ownHeading.current?.focus())
  }

  const setHeading = (node: HTMLElement | null) => {
    ownHeading.current = node
    if (typeof headingRef === 'function') headingRef(node)
    else if (headingRef) (headingRef as React.RefObject<HTMLElement | null>).current = node
  }

  return (
    <Box component="section" aria-labelledby={headingId} data-testid="conversations-settings">
      <Typography id={headingId} ref={setHeading} tabIndex={-1} component="h3" fontWeight="bold" mb={1} sx={{ fontSize: 'inherit', outline: 'none' }}>
        {t('conversations:title')}
      </Typography>
      <Typography variant="body2" mb={1}>
        {t('conversations:settings.storedInBrowser')}
      </Typography>
      <Typography variant="body2" color="text.secondary" data-testid="conversations-settings-count">
        {t('conversations:settings.count', { count: conversations.length })}
      </Typography>
      {estimate?.usage !== undefined && estimate.quota !== undefined && (
        <Typography variant="body2" color="text.secondary" data-testid="conversations-settings-usage">
          {t('conversations:settings.usage', { used: formatBytes(estimate.usage, i18n.language), quota: formatBytes(estimate.quota, i18n.language) })}
        </Typography>
      )}

      <Box sx={{ mt: 2 }}>
        <Button
          variant="outlined"
          disabled={conversations.length === 0 || downloading}
          aria-busy={downloading}
          startIcon={downloading ? <CircularProgress size={16} color="inherit" aria-hidden /> : <DownloadIcon />}
          onClick={() => void download()}
          data-testid="conversations-settings-download"
        >
          {downloading ? t('conversations:settings.downloading') : t('conversations:settings.download')}
        </Button>
      </Box>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 2 }}>
        <TextField
          select
          size="small"
          id={olderThanId}
          label={t('conversations:settings.olderThanLabel')}
          value={days}
          onChange={(event) => setDays(Number(event.target.value) as OlderThanDays)}
          sx={{ minWidth: '16rem' }}
          data-testid="conversations-settings-older-than"
        >
          {DELETE_OLDER_THAN_DAYS.map((option) => (
            <MenuItem key={option} value={option}>
              {t('conversations:settings.days', { count: option })}
            </MenuItem>
          ))}
        </TextField>
        <Button
          ref={olderThanButton}
          variant="outlined"
          color="error"
          disabled={olderIds.length === 0}
          onClick={() => confirm({ type: 'olderThan', days, ids: olderIds })}
          data-testid="conversations-settings-delete-older"
        >
          {t('conversations:settings.deleteOlder', { count: olderIds.length })}
        </Button>
      </Box>

      <Box sx={{ mt: 2 }}>
        <Button
          ref={allButton}
          variant="outlined"
          color="error"
          disabled={conversations.length === 0}
          onClick={() =>
            confirm({
              type: 'all',
              ids: conversations.map((conversation) => conversation.id),
            })
          }
          data-testid="conversations-settings-delete-all"
        >
          {t('conversations:settings.deleteAll')}
        </Button>
      </Box>

      {pending && (
        <Dialog
          open={dialogOpen}
          onClose={() => closeDialog(() => triggerOf(pending).current?.focus())}
          disableRestoreFocus
          aria-labelledby={dialogTitleId}
          aria-describedby={dialogTextId}
          slotProps={{ transition: { onExited: onDialogExited } }}
          data-testid="conversations-settings-confirm-dialog"
        >
          <DialogTitle id={dialogTitleId}>
            {pending.type === 'all' ? t('conversations:settings.deleteAllTitle') : t('conversations:settings.deleteOlderTitle')}
          </DialogTitle>
          <DialogContent>
            <DialogContentText id={dialogTextId} data-testid="conversations-settings-confirm-message">
              {pending.type === 'all'
                ? t('conversations:settings.deleteAllMessage', { count: pending.ids.length })
                : t('conversations:settings.deleteOlderMessage', { count: pending.ids.length, days: pending.days })}{' '}
              {t('conversations:settings.downloadFirst')}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => closeDialog(() => triggerOf(pending).current?.focus())} autoFocus>
              {t('common:cancel')}
            </Button>
            <Button variant="contained" color="error" onClick={() => remove(pending)} data-testid="conversations-settings-confirm">
              {t('common:delete')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  )
}
