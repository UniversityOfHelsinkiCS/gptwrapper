import DeleteOutline from '@mui/icons-material/DeleteOutline'
import DriveFileRenameOutline from '@mui/icons-material/DriveFileRenameOutline'
import ExpandMore from '@mui/icons-material/ExpandMore'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import Refresh from '@mui/icons-material/Refresh'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type FocusEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { focusIndicatorStyle } from '../../util/accessibility'
import safeLocalStorage from '../../util/safeLocalStorage'
import {
  ensureReservedFolders,
  importFiles,
  intoFolder,
  sourcesFromDataTransfer,
  sourcesFromFiles,
  uploadFileType,
  type ImportResult,
  type ImportSource,
} from '../../util/myFiles/importFiles'
import { downloadMyFile, saveBlob } from '../../util/myFiles/download'
import { exportAgentNotes, NOTES_ZIP_FILE_NAME, NotesZipError, readAgentNotesZip, replaceAgentNotes, type NotesZipFile } from '../../util/myFiles/notesZip'
import {
  AGENT_NOTES_FOLDER,
  DEFAULT_FOLDER,
  OUTPUTS_FOLDER,
  RESERVED_FOLDERS,
  baseName,
  isReservedPath,
  joinPath,
  parentPath,
  splitPath,
} from '../../util/myFiles/paths'
import { getPdfTextCache } from '../../util/myFiles/pdfText'
import { isMyFilesError, type MyFilesEntry, type MyFilesStore } from '../../util/myFiles/store'
import ConfirmDialog from '../ChatV2/general/ConfirmDialog'
import { folderLabel } from './folderLabel'
import { ExperimentalChip } from './ExperimentalChip'
import { useMyFilesStore } from './MyFilesStoreContext'
import { useFileViewer } from '../FileViewer/FileViewerContext'
import { trackFeatureEvent } from '../../util/featureEvents'
import { viewerFileKind } from '../FileViewer/fileKind'

const PERSIST_REQUESTED_KEY = 'myFilesPersistRequested'

const formatBytes = (bytes: number, locale: string) => {
  const units = ['B', 'kB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`
}

/** Asks the browser once (per browser) not to evict the store under storage pressure. The answer is not shown: browsers decide silently. */
const requestPersistenceOnce = async () => {
  if (safeLocalStorage.getItem(PERSIST_REQUESTED_KEY) || !navigator.storage?.persist) return
  safeLocalStorage.setItem(PERSIST_REQUESTED_KEY, 'true')
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch {
    // Not fatal: the store works without persistence, it is just evictable.
  }
}

interface FolderGroup {
  name: string
  /** Full path from the My files root, e.g. `Course/week1`. */
  path: string
  reserved: boolean
  /** The files directly in this folder. */
  files: MyFilesEntry[]
  subfolders: FolderGroup[]
  /** Files in this folder and all its subfolders. */
  fileCount: number
  /** Bytes in this folder and all its subfolders. */
  size: number
}

/** The app's own folders, in the order they are shown: single added files first, then the folders the assistant fills. */
const DEFAULT_FOLDERS: readonly string[] = [DEFAULT_FOLDER, ...RESERVED_FOLDERS]

const newGroup = (path: string): FolderGroup => ({
  name: baseName(path),
  path,
  reserved: isReservedPath(path),
  files: [],
  subfolders: [],
  fileCount: 0,
  size: 0,
})

const groupEntries = (entries: MyFilesEntry[]) => {
  const groups = new Map<string, FolderGroup>()
  const top: FolderGroup[] = []
  /** The group for a folder path, created with its parents as needed. */
  const groupFor = (path: string): FolderGroup => {
    const existing = groups.get(path)
    if (existing) return existing
    const group = newGroup(path)
    groups.set(path, group)
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
    if (parent === null) top.push(group)
    else groupFor(parent).subfolders.push(group)
    return group
  }
  const rootFiles: MyFilesEntry[] = []
  for (const entry of entries) {
    if (entry.kind === 'directory') {
      groupFor(entry.path)
      continue
    }
    const slash = entry.path.lastIndexOf('/')
    if (slash === -1) {
      rootFiles.push(entry)
      continue
    }
    groupFor(entry.path.slice(0, slash)).files.push(entry)
    // Counts and sizes include everything below, so each folder on the way up gets the file.
    for (let path = entry.path.slice(0, slash); ; path = path.slice(0, path.lastIndexOf('/'))) {
      const group = groupFor(path)
      group.fileCount++
      group.size += entry.size
      if (!path.includes('/')) break
    }
  }
  for (const group of groups.values()) group.subfolders.sort((a, b) => a.name.localeCompare(b.name))
  const userFolders = top.filter((folder) => !DEFAULT_FOLDERS.includes(folder.name)).sort((a, b) => a.name.localeCompare(b.name))
  const defaultFolders = top
    .filter((folder) => DEFAULT_FOLDERS.includes(folder.name))
    .sort((a, b) => DEFAULT_FOLDERS.indexOf(a.name) - DEFAULT_FOLDERS.indexOf(b.name))
  return { userFolders, defaultFolders, rootFiles }
}

type FileStatus = 'added' | 'updated'

const rowSx = {
  flex: 1,
  display: 'flex',
  justifyContent: 'flex-start',
  alignItems: 'center',
  gap: 1,
  textAlign: 'left',
  p: 0.75,
  borderRadius: '0.5rem',
  font: 'inherit',
  color: 'inherit',
} as const

/** What the delete confirmation is about: a file, or a folder with the number of files in it. */
type DeleteTarget = { path: string; name: string; kind: 'file' } | { path: string; name: string; kind: 'directory'; fileCount: number }

/** The app's own top-level folders cannot be renamed; Outputs and Agent notes cannot be deleted either (they are recreated). */
const canRenameFolder = (folder: FolderGroup) => folder.path.includes('/') || !(folder.reserved || folder.name === DEFAULT_FOLDER)
const canDeleteFolder = (folder: FolderGroup) => folder.path.includes('/') || !folder.reserved

/** An icon button with a tooltip. The tooltip is left out while it is disabled, as MUI cannot show one there. */
const IconAction = ({
  label,
  tooltip,
  onClick,
  disabled,
  testId,
  children,
}: {
  label: string
  tooltip: string
  onClick: () => void
  disabled?: boolean
  testId: string
  children: ReactNode
}) => {
  const button = (
    <IconButton size="small" aria-label={label} onClick={onClick} disabled={disabled} data-testid={testId}>
      {children}
    </IconButton>
  )
  return disabled ? (
    button
  ) : (
    <Tooltip title={tooltip} describeChild>
      {button}
    </Tooltip>
  )
}

/** Rename and delete buttons for a folder, for the actions the folder allows. */
const FolderActions = ({
  folder,
  name,
  disabled,
  onRename,
  onDelete,
}: {
  folder: FolderGroup
  name: string
  disabled: boolean
  onRename: (folder: FolderGroup) => void
  onDelete: (target: DeleteTarget) => void
}) => {
  const { t } = useTranslation()
  const params = { name, interpolation: { escapeValue: false } }
  return (
    <Box sx={{ display: 'flex', flexShrink: 0 }}>
      {canRenameFolder(folder) && (
        <IconAction
          label={t('myFiles:renameFolderNamed', params)}
          tooltip={t('myFiles:rename')}
          onClick={() => onRename(folder)}
          disabled={disabled}
          testId="my-files-rename-folder"
        >
          <DriveFileRenameOutline fontSize="small" />
        </IconAction>
      )}
      {canDeleteFolder(folder) && (
        <IconAction
          label={t('myFiles:deleteFolderNamed', params)}
          tooltip={t('common:delete')}
          onClick={() => onDelete({ path: folder.path, name, kind: 'directory', fileCount: folder.fileCount })}
          disabled={disabled}
          testId="my-files-delete-folder"
        >
          <DeleteOutline fontSize="small" />
        </IconAction>
      )}
    </Box>
  )
}

const FileTable = ({
  files,
  stripPrefix,
  statuses,
  label,
  actions,
  details,
}: {
  files: MyFilesEntry[]
  stripPrefix: string
  statuses: Map<string, FileStatus>
  label: string
  /** Buttons for each file (download, view), in a column of their own. */
  actions?: (file: MyFilesEntry) => ReactNode
  /** Shown in a row under the file when not null, e.g. the text of a note. */
  details?: (file: MyFilesEntry) => ReactNode
}) => {
  const { t, i18n } = useTranslation()
  const columns = actions ? 4 : 3
  return (
    <Table size="small" aria-label={label}>
      <TableHead>
        <TableRow>
          <TableCell>{t('myFiles:name')}</TableCell>
          <TableCell align="right">{t('myFiles:size')}</TableCell>
          <TableCell>{t('myFiles:modified')}</TableCell>
          {actions && (
            <TableCell>
              <Box component="span" sx={visuallyHidden}>
                {t('myFiles:actions')}
              </Box>
            </TableCell>
          )}
        </TableRow>
      </TableHead>
      <TableBody>
        {files.flatMap((file) => {
          const status = statuses.get(file.path)
          const detail = details?.(file)
          return [
            <TableRow key={file.path} data-testid="my-files-file" data-path={file.path} data-status={status}>
              <TableCell sx={{ wordBreak: 'break-word' }}>
                {stripPrefix ? file.path.slice(stripPrefix.length + 1) : file.path}
                {status && (
                  <Chip
                    size="small"
                    sx={{ ml: 1 }}
                    color={status === 'updated' ? 'info' : 'success'}
                    label={t(status === 'updated' ? 'myFiles:statusUpdated' : 'myFiles:statusAdded')}
                  />
                )}
              </TableCell>
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                {formatBytes(file.size, i18n.language)}
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{new Date(file.lastModified).toLocaleString(i18n.language)}</TableCell>
              {actions && <TableCell sx={{ whiteSpace: 'nowrap' }}>{actions(file)}</TableCell>}
            </TableRow>,
            ...(detail
              ? [
                  <TableRow key={`${file.path}-details`}>
                    <TableCell colSpan={columns}>{detail}</TableCell>
                  </TableRow>,
                ]
              : []),
          ]
        })}
      </TableBody>
    </Table>
  )
}

/** The text of a note in `Agent notes/`, read when it is opened. */
const NoteText = ({ store, path }: { store: MyFilesStore; path: string }) => {
  const { t } = useTranslation()
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    store.readText(path).then(
      (value) => !cancelled && setText(value),
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [store, path])

  if (failed) return <Typography color="error">{t('myFiles:error')}</Typography>
  if (text === null) return <LinearProgress aria-label={t('common:loading')} />
  return (
    <Box
      component="pre"
      tabIndex={0}
      aria-label={t('myFiles:noteContent', { name: baseName(path), interpolation: { escapeValue: false } })}
      data-testid="my-files-note-text"
      sx={{
        m: 0,
        p: 1,
        maxHeight: '20rem',
        overflow: 'auto',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        bgcolor: 'action.hover',
        borderRadius: '0.5rem',
        ...focusIndicatorStyle(),
      }}
    >
      {text}
    </Box>
  )
}

/** A folder's toggle row: a button that expands it, or plain text when there is nothing in it. */
const FolderToggle = ({
  folder,
  name,
  open,
  onToggle,
  contentId,
}: {
  folder: FolderGroup
  name: string
  open: boolean
  onToggle: () => void
  contentId: string
}) => {
  const { t, i18n } = useTranslation()
  const label = (
    <>
      <FolderOutlined fontSize="small" aria-hidden />
      <Box component="span" sx={{ fontWeight: 'bold', wordBreak: 'break-word' }}>
        {name}
      </Box>
      <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.875rem' }}>
        {t('myFiles:folderSummary', { files: folder.fileCount, size: formatBytes(folder.size, i18n.language) })}
      </Box>
    </>
  )
  // An empty folder has nothing to expand, so it is plain text rather than a button.
  if (!folder.files.length && !folder.subfolders.length) return <Box sx={rowSx}>{label}</Box>
  return (
    <ButtonBase
      aria-expanded={open}
      aria-controls={open ? contentId : undefined}
      onClick={onToggle}
      sx={{ ...rowSx, '&:hover': { backgroundColor: 'action.hover' }, ...focusIndicatorStyle() }}
    >
      {label}
      <ExpandMore fontSize="small" aria-hidden sx={{ ml: 'auto', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
    </ButtonBase>
  )
}

interface FolderContentsProps {
  statuses: Map<string, FileStatus>
  actions?: (file: MyFilesEntry) => ReactNode
  details?: (file: MyFilesEntry) => ReactNode
  disabled: boolean
  onRename: (folder: FolderGroup) => void
  onDelete: (target: DeleteTarget) => void
}

/** An opened folder: its subfolders, each openable in turn, then the files directly in it. */
const FolderContents = ({ folder, label, id, ...props }: FolderContentsProps & { folder: FolderGroup; label: string; id: string }) => (
  <Box id={id} sx={{ pl: 4, pb: 1 }}>
    {folder.subfolders.length > 0 && (
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {folder.subfolders.map((subfolder) => (
          <SubfolderItem key={subfolder.path} folder={subfolder} {...props} />
        ))}
      </Box>
    )}
    {folder.files.length > 0 && (
      <FileTable files={folder.files} stripPrefix={folder.path} statuses={props.statuses} label={label} actions={props.actions} details={props.details} />
    )}
  </Box>
)

const SubfolderItem = ({ folder, ...props }: FolderContentsProps & { folder: FolderGroup }) => {
  const [open, setOpen] = useState(false)
  const contentId = useId()
  return (
    <Box component="li" data-testid="my-files-subfolder" data-folder={folder.path}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <FolderToggle folder={folder} name={folder.name} open={open} onToggle={() => setOpen((value) => !value)} contentId={contentId} />
        <FolderActions folder={folder} name={folder.name} disabled={props.disabled} onRename={props.onRename} onDelete={props.onDelete} />
      </Box>
      {open && <FolderContents folder={folder} label={folder.path} id={contentId} {...props} />}
    </Box>
  )
}

const FolderItem = ({
  folder,
  statuses,
  onSync,
  disabled,
  store,
  onExportNotes,
  onImportNotes,
  onDownloadError,
  onOpenFile,
  onRename,
  onDelete,
}: {
  folder: FolderGroup
  statuses: Map<string, FileStatus>
  onSync: (folder: string) => void
  disabled: boolean
  store: MyFilesStore
  onExportNotes: () => void
  onImportNotes: () => void
  onDownloadError: () => void
  /** Opens a file in the viewer; not given when the viewer is not available. */
  onOpenFile?: (path: string) => void
  onRename: (folder: FolderGroup) => void
  onDelete: (target: DeleteTarget) => void
}) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState<string[]>([])
  const isOutputs = folder.name === OUTPUTS_FOLDER
  const isNotes = folder.name === AGENT_NOTES_FOLDER
  const params = { interpolation: { escapeValue: false } }

  const download = async (path: string) => {
    try {
      await downloadMyFile(store, path)
    } catch {
      onDownloadError()
    }
  }

  const folderActions = isOutputs
    ? (file: MyFilesEntry) => (
        <Button
          size="small"
          onClick={() => void download(file.path)}
          aria-label={t('myFiles:downloadNamed', { ...params, name: file.name })}
          data-testid="my-files-download"
        >
          {t('myFiles:download')}
        </Button>
      )
    : isNotes
      ? (file: MyFilesEntry) => {
          const shown = viewing.includes(file.path)
          return (
            <Button
              size="small"
              aria-expanded={shown}
              onClick={() => setViewing((current) => (shown ? current.filter((p) => p !== file.path) : [...current, file.path]))}
              aria-label={t(shown ? 'myFiles:hideNoteNamed' : 'myFiles:viewNoteNamed', { ...params, name: file.name })}
              data-testid="my-files-view-note"
            >
              {t(shown ? 'myFiles:hideNote' : 'myFiles:viewNote')}
            </Button>
          )
        }
      : undefined
  const actions = fileActions(t, folderActions, { onOpenFile, onDelete, disabled })
  const details = isNotes ? (file: MyFilesEntry) => (viewing.includes(file.path) ? <NoteText store={store} path={file.path} /> : null) : undefined
  const contentId = useId()
  const hasFiles = folder.fileCount > 0
  const name = folderLabel(t, folder.name)

  return (
    <Box component="li" data-testid="my-files-folder" data-folder={folder.name} sx={{ borderBottom: '1px solid', borderColor: 'divider', py: 0.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <FolderToggle folder={folder} name={name} open={open} onToggle={() => setOpen((value) => !value)} contentId={contentId} />
        {folder.reserved || folder.name === DEFAULT_FOLDER ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 1 }}>
            {t(folder.reserved ? 'myFiles:reserved' : 'myFiles:defaultFolderHint')}
          </Typography>
        ) : (
          <IconAction
            label={t('myFiles:syncFolderNamed', { ...params, name })}
            tooltip={t('myFiles:syncFolder')}
            onClick={() => onSync(folder.name)}
            disabled={disabled}
            testId="my-files-sync-folder"
          >
            <Refresh fontSize="small" />
          </IconAction>
        )}
        <FolderActions folder={folder} name={name} disabled={disabled} onRename={onRename} onDelete={onDelete} />
      </Box>
      {isNotes && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pl: 4, pb: 0.5 }}>
          <Button size="small" variant="outlined" onClick={onExportNotes} disabled={disabled || !hasFiles} data-testid="my-files-export-notes">
            {t('myFiles:exportNotes')}
          </Button>
          <Button size="small" variant="outlined" onClick={onImportNotes} disabled={disabled} data-testid="my-files-import-notes">
            {t('myFiles:importNotes')}
          </Button>
        </Box>
      )}
      {open && (
        <FolderContents
          folder={folder}
          label={name}
          id={contentId}
          statuses={statuses}
          actions={actions}
          details={details}
          disabled={disabled}
          onRename={onRename}
          onDelete={onDelete}
        />
      )}
    </Box>
  )
}

/**
 * A file's buttons: "Open" for the files the viewer can show (PDF, Markdown and other text), then the folder's own
 * actions, then a delete icon.
 */
const fileActions = (
  t: TFunction,
  actions: ((file: MyFilesEntry) => ReactNode) | undefined,
  { onOpenFile, onDelete, disabled }: { onOpenFile: ((path: string) => void) | undefined; onDelete: (target: DeleteTarget) => void; disabled: boolean },
): ((file: MyFilesEntry) => ReactNode) => {
  const ActionsFor = (file: MyFilesEntry) => {
    const params = { name: file.name, interpolation: { escapeValue: false } }
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        {onOpenFile && viewerFileKind(file) && (
          <Button size="small" onClick={() => onOpenFile(file.path)} aria-label={t('myFiles:openNamed', params)} data-testid="my-files-open">
            {t('myFiles:open')}
          </Button>
        )}
        {actions?.(file)}
        <IconAction
          label={t('myFiles:deleteNamed', params)}
          tooltip={t('common:delete')}
          onClick={() => onDelete({ path: file.path, name: file.name, kind: 'file' })}
          disabled={disabled}
          testId="my-files-delete-file"
        >
          <DeleteOutline fontSize="small" />
        </IconAction>
      </Box>
    )
  }
  return ActionsFor
}

const resultStatuses = (result: ImportResult | null) => {
  const statuses = new Map<string, FileStatus>()
  for (const path of result?.added ?? []) statuses.set(path, 'added')
  for (const path of result?.updated ?? []) statuses.set(path, 'updated')
  return statuses
}

const MyFilesContent = ({ store, onOpenFile }: { store: MyFilesStore; onOpenFile?: (path: string) => void }) => {
  const { t, i18n } = useTranslation()
  const [entries, setEntries] = useState<MyFilesEntry[] | null>(null)
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [pendingImport, setPendingImport] = useState<{ name: string; files: NotesZipFile[] } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null)
  const [renaming, setRenaming] = useState<FolderGroup | null>(null)
  const notesZipInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const filesInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const syncTargetRef = useRef<string | null>(null)
  const busy = progress !== null

  const refresh = useCallback(async () => {
    try {
      setEntries(await store.list('', { recursive: true }))
      setEstimate((await navigator.storage?.estimate?.()) ?? null)
    } catch {
      setError(true)
    }
  }, [store])

  useEffect(() => {
    void (async () => {
      await requestPersistenceOnce()
      try {
        await ensureReservedFolders(store)
      } catch {
        setError(true)
      }
      await refresh()
    })()
  }, [store, refresh])

  const runImport = async (sources: ImportSource[]) => {
    if (!sources.length) return
    setError(false)
    setNotice(null)
    setResult(null)
    setProgress({ done: 0, total: sources.length })
    trackFeatureEvent({ feature: 'my_files', action: 'upload', fileCount: sources.length, fileType: uploadFileType(sources.map((source) => source.path)) })
    try {
      setResult(await importFiles(store, sources, { onProgress: (done, total) => setProgress({ done, total }) }))
    } catch {
      setError(true)
    } finally {
      setProgress(null)
      await refresh()
    }
  }

  const handleInputChange = (input: HTMLInputElement | null) => {
    if (!input?.files) return
    let sources = sourcesFromFiles(input.files)
    const target = syncTargetRef.current
    if (input === folderInputRef.current && target) sources = intoFolder(sources, target)
    syncTargetRef.current = null
    // Cleared so that picking the same selection again fires change again.
    input.value = ''
    void runImport(sources)
  }

  const pickFolder = (syncTarget: string | null) => {
    syncTargetRef.current = syncTarget
    folderInputRef.current?.click()
  }

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    if (busy) return
    const sources = await sourcesFromDataTransfer(event.dataTransfer)
    await runImport(sources)
  }

  const handleExportNotes = async () => {
    setNotice(null)
    try {
      saveBlob(await exportAgentNotes(store), NOTES_ZIP_FILE_NAME)
    } catch {
      setError(true)
    }
  }

  const zipErrorText = (error: unknown) => {
    if (!(error instanceof NotesZipError)) return t('myFiles:importNotesInvalid')
    switch (error.code) {
      case 'invalid_path':
        return t('myFiles:importNotesInvalidPath', { path: error.path ?? '', interpolation: { escapeValue: false } })
      case 'too_large':
        return t('myFiles:importNotesTooLarge')
      case 'too_many_files':
        return t('myFiles:importNotesTooMany')
      case 'empty':
        return t('myFiles:importNotesEmpty')
      default:
        return t('myFiles:importNotesInvalid')
    }
  }

  /** Checks the picked zip first; the notes are replaced only after the student confirms. */
  const handleNotesZip = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setNotice(null)
    setResult(null)
    try {
      const files = await readAgentNotesZip(file)
      if (files.length === 0) throw new NotesZipError('empty')
      setPendingImport({ name: file.name, files })
    } catch (zipError) {
      setNotice({ text: zipErrorText(zipError), error: true })
    }
  }

  const confirmImport = async () => {
    const pending = pendingImport
    setPendingImport(null)
    if (!pending) return
    try {
      await replaceAgentNotes(store, pending.files)
      setNotice({ text: t('myFiles:importNotesDone', { files: pending.files.length }) })
    } catch {
      setError(true)
    }
    await refresh()
  }

  const handleClear = async () => {
    setConfirmClear(false)
    setResult(null)
    try {
      await store.clear()
      // The text extracted from PDFs is kept outside the tree.
      await getPdfTextCache()?.clear()
      await ensureReservedFolders(store)
    } catch {
      setError(true)
    }
    await refresh()
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    setNotice(null)
    try {
      await store.delete(target.path)
    } catch (deleteError) {
      // Already gone, e.g. deleted in another tab: the refresh shows that.
      if (!isMyFilesError(deleteError, 'not_found')) setError(true)
    }
    await refresh()
  }

  const renameFolder = async (folder: FolderGroup, newName: string) => {
    setRenaming(null)
    setNotice(null)
    try {
      await store.rename(folder.path, joinPath(parentPath(folder.path), newName))
    } catch {
      setError(true)
    }
    await refresh()
  }

  const { userFolders, defaultFolders, rootFiles } = useMemo(() => groupEntries(entries ?? []), [entries])
  const statuses = useMemo(() => resultStatuses(result), [result])
  const hasUserFiles = userFolders.length > 0 || defaultFolders.some((folder) => folder.fileCount) || rootFiles.length > 0
  const userFoldersHeadingId = useId()
  const defaultFoldersHeadingId = useId()
  const folderItem = (folder: FolderGroup) => (
    <FolderItem
      key={folder.name}
      folder={folder}
      statuses={statuses}
      onSync={pickFolder}
      disabled={busy}
      store={store}
      onExportNotes={() => void handleExportNotes()}
      onImportNotes={() => notesZipInputRef.current?.click()}
      onDownloadError={() => setNotice({ text: t('myFiles:downloadFailed'), error: true })}
      onOpenFile={onOpenFile}
      onRename={setRenaming}
      onDelete={setPendingDelete}
    />
  )
  const folderList = (headingId: string, heading: string, folders: FolderGroup[], testId: string) => (
    <Box component="section" aria-labelledby={headingId} sx={{ mb: 2 }} data-testid={testId}>
      <Typography id={headingId} component="h3" variant="subtitle2" sx={{ mb: 0.5 }}>
        {heading}
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {folders.map(folderItem)}
      </Box>
    </Box>
  )

  return (
    <>
      <DialogContentText sx={{ mb: 1 }}>{t('myFiles:intro')}</DialogContentText>
      <Alert severity="info" sx={{ mb: 2 }}>
        {t('myFiles:cacheNotice')}
      </Alert>

      <input
        ref={filesInputRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-label={t('myFiles:addFiles')}
        onChange={(event) => handleInputChange(event.currentTarget)}
        data-testid="my-files-input-files"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-label={t('myFiles:addFolder')}
        // React has no typed prop for the folder picker attribute.
        {...({ webkitdirectory: '' } as object)}
        onChange={(event) => handleInputChange(event.currentTarget)}
        data-testid="my-files-input-folder"
      />

      <Box
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        data-testid="my-files-drop-zone"
        sx={{
          border: '2px dashed',
          borderColor: dragging ? 'primary.main' : 'divider',
          bgcolor: dragging ? 'action.hover' : 'transparent',
          borderRadius: '0.75rem',
          p: 2,
          mb: 2,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1,
        }}
      >
        <Button variant="contained" disableElevation onClick={() => filesInputRef.current?.click()} disabled={busy} data-testid="my-files-add-files">
          {t('myFiles:addFiles')}
        </Button>
        <Button variant="outlined" onClick={() => pickFolder(null)} disabled={busy} data-testid="my-files-add-folder">
          {t('myFiles:addFolder')}
        </Button>
        <Typography variant="body2" color="text.secondary">
          {t('myFiles:dropHint')}
        </Typography>
      </Box>

      <input
        ref={notesZipInputRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        tabIndex={-1}
        aria-label={t('myFiles:importNotes')}
        onChange={(event) => void handleNotesZip(event.currentTarget)}
        data-testid="my-files-input-notes-zip"
      />

      <Box role="status" aria-live="polite" data-testid="my-files-status" sx={{ mb: 2 }}>
        {notice && (
          <Typography variant="body2" color={notice.error ? 'error' : undefined}>
            {notice.text}
          </Typography>
        )}
        {progress && (
          <>
            <Typography variant="body2">{t('myFiles:copying', { done: progress.done, total: progress.total })}</Typography>
            <LinearProgress variant="determinate" value={progress.total ? (100 * progress.done) / progress.total : 0} aria-hidden />
          </>
        )}
        {result && (
          <Typography variant="body2">
            {t('myFiles:result', { added: result.added.length, updated: result.updated.length, skipped: result.skipped.length })}
            {result.refused.length > 0 && <> {t('myFiles:refused', { refused: result.refused.length })}</>}
          </Typography>
        )}
        {error && (
          <Typography variant="body2" color="error">
            {t('myFiles:error')}
          </Typography>
        )}
      </Box>

      {entries === null ? (
        <LinearProgress aria-label={t('common:loading')} />
      ) : (
        <>
          {!hasUserFiles && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t('myFiles:empty')}
            </Typography>
          )}
          {userFolders.length > 0 && folderList(userFoldersHeadingId, t('myFiles:yourFolders'), userFolders, 'my-files-user-folders')}
          {defaultFolders.length > 0 && folderList(defaultFoldersHeadingId, t('myFiles:defaultFolders'), defaultFolders, 'my-files-default-folders')}
          {rootFiles.length > 0 && (
            <Box sx={{ mt: 2 }}>
              <FileTable
                files={rootFiles}
                stripPrefix=""
                statuses={statuses}
                label={t('myFiles:looseFiles')}
                actions={fileActions(t, undefined, { onOpenFile, onDelete: setPendingDelete, disabled: busy })}
              />
            </Box>
          )}
        </>
      )}

      {estimate?.usage !== undefined && estimate.quota !== undefined && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }} data-testid="my-files-usage">
          {t('myFiles:usage', { used: formatBytes(estimate.usage, i18n.language), quota: formatBytes(estimate.quota, i18n.language) })}
        </Typography>
      )}

      <Box sx={{ mt: 2 }}>
        <Button color="error" variant="outlined" onClick={() => setConfirmClear(true)} disabled={busy || !hasUserFiles} data-testid="my-files-clear">
          {t('myFiles:clear')}
        </Button>
      </Box>

      <ConfirmDialog
        open={confirmClear}
        title={t('myFiles:clearConfirmTitle')}
        message={t('myFiles:clearConfirmMessage')}
        confirmText={t('myFiles:clear')}
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClear}
      />
      <ConfirmDialog
        open={pendingImport !== null}
        title={t('myFiles:importNotesConfirmTitle')}
        message={t('myFiles:importNotesConfirmMessage', {
          files: pendingImport?.files.length ?? 0,
          name: pendingImport?.name ?? '',
          interpolation: { escapeValue: false },
        })}
        confirmText={t('myFiles:importNotesConfirm')}
        onCancel={() => setPendingImport(null)}
        onConfirm={confirmImport}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        title={t(pendingDelete?.kind === 'directory' ? 'myFiles:deleteFolderConfirmTitle' : 'myFiles:deleteFileConfirmTitle', {
          name: pendingDelete?.name ?? '',
          interpolation: { escapeValue: false },
        })}
        message={
          pendingDelete?.kind === 'directory'
            ? t('myFiles:deleteFolderConfirmMessage', { files: pendingDelete.fileCount })
            : t('myFiles:deleteFileConfirmMessage')
        }
        confirmText={t('common:delete')}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
      <RenameFolderDialog
        folder={renaming}
        entries={entries ?? []}
        onCancel={() => setRenaming(null)}
        onRename={(folder, newName) => void renameFolder(folder, newName)}
      />
    </>
  )
}

/** A single valid path segment: no slashes, no '.' or '..', no control characters, not too long. */
const isFolderName = (name: string) => {
  try {
    const segments = splitPath(name)
    return segments.length === 1 && segments[0] === name
  } catch {
    return false
  }
}

type RenameError = 'renameEmpty' | 'renameInvalid' | 'renameReserved' | 'renameExists'

/** Why `name` cannot be the new name of `folder`, or null when it can. */
const renameError = (folder: FolderGroup, name: string, entries: MyFilesEntry[]): RenameError | null => {
  if (!name) return 'renameEmpty'
  if (!isFolderName(name)) return 'renameInvalid'
  const isTopLevel = !folder.path.includes('/')
  if (isTopLevel && isReservedPath(name)) return 'renameReserved'
  const target = joinPath(parentPath(folder.path), name)
  if (target !== folder.path && entries.some((entry) => entry.path === target)) return 'renameExists'
  return null
}

const RenameFolderDialog = ({
  folder,
  entries,
  onCancel,
  onRename,
}: {
  folder: FolderGroup | null
  entries: MyFilesEntry[]
  onCancel: () => void
  onRename: (folder: FolderGroup, newName: string) => void
}) => {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    setName(folder?.name ?? '')
    setTouched(false)
  }, [folder])

  const trimmed = name.trim()
  const error = folder ? renameError(folder, trimmed, entries) : null
  const params = { name: trimmed, interpolation: { escapeValue: false } }

  const submit = () => {
    setTouched(true)
    if (!folder || error) return
    if (trimmed === folder.name) onCancel()
    else onRename(folder, trimmed)
  }

  return (
    <Dialog open={folder !== null} onClose={onCancel} fullWidth maxWidth="xs" data-testid="my-files-rename-dialog">
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <DialogTitle>{t('myFiles:renameFolderTitle', { name: folder?.name ?? '', interpolation: { escapeValue: false } })}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label={t('myFiles:newName')}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setTouched(true)
            }}
            error={touched && error !== null}
            helperText={touched && error ? t(`myFiles:${error}`, params) : ' '}
            slotProps={{ htmlInput: { 'data-testid': 'my-files-rename-input', onFocus: (event: FocusEvent<HTMLInputElement>) => event.target.select() } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>{t('common:cancel')}</Button>
          <Button type="submit" variant="contained" disabled={touched && error !== null} data-testid="my-files-rename-confirm">
            {t('myFiles:rename')}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}

/** The My files dialog: the student's files cached in this browser (OPFS). Admin-only and not in embedded mode; the caller decides. */
const MyFilesDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { t } = useTranslation()
  const store = useMyFilesStore()
  const viewer = useFileViewer()
  // Opening a file moves focus to the viewer, so the dialog must not return it to the My files button.
  const [openingFile, setOpeningFile] = useState(false)
  useEffect(() => {
    if (open) setOpeningFile(false)
  }, [open])

  const openFile = viewer
    ? (path: string) => {
        setOpeningFile(true)
        viewer.open({ path }, 'my_files')
        onClose()
      }
    : undefined

  return (
    <Dialog open={open} onClose={onClose} disableRestoreFocus={openingFile} fullWidth maxWidth="md" data-testid="my-files-dialog">
      <DialogTitle>
        {t('myFiles:title')}
        <ExperimentalChip />
      </DialogTitle>
      <DialogContent>
        {store ? <MyFilesContent store={store} onOpenFile={openFile} /> : <Alert severity="warning">{t('myFiles:unsupported')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} data-testid="my-files-close">
          {t('common:close')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default MyFilesDialog
