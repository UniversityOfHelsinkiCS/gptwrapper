import ChevronRight from '@mui/icons-material/ChevronRight'
import Close from '@mui/icons-material/Close'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined'
import DriveFileRenameOutline from '@mui/icons-material/DriveFileRenameOutline'
import ExpandMore from '@mui/icons-material/ExpandMore'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined'
import Refresh from '@mui/icons-material/Refresh'
import {
  AlertTitle,
  alpha,
  Box,
  Button,
  ButtonBase,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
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
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type FocusEvent, type ReactNode } from 'react'
import { visuallyHidden } from '@mui/utils'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { focusDialogTitle, focusIndicatorStyle } from '../../util/accessibility'
import { requestStoragePersistenceOnce } from '../../util/storagePersistence'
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
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import { InfoBox } from '../common/InfoBox'
import { focusAfterDelete, focusKey } from './deleteFocus'
import { folderLabel } from './folderLabel'
import { ExperimentalChip } from './ExperimentalChip'
import { useMyFilesStore } from './MyFilesStoreContext'
import { useFileViewer } from '../FileViewer/FileViewerContext'
import { trackFeatureEvent } from '../../util/featureEvents'
import { viewerFileKind } from '../FileViewer/fileKind'
import { formatBytes } from '../../util/formatBytes'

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

const REFOCUS_RETRY_INTERVAL = 100
// Covers a closing confirmation's transition
const REFOCUS_WAIT_LIMIT = 1_000

const useIsNarrow = () => useMediaQuery(useTheme().breakpoints.down('sm'))

const rowSx = {
  flex: 1,
  minHeight: 44,
  display: 'flex',
  justifyContent: 'flex-start',
  alignItems: 'center',
  gap: 1.5,
  textAlign: 'left',
  p: 0.5,
  borderRadius: '0.5rem',
  font: 'inherit',
  color: 'inherit',
} as const

const DialogSection = ({
  title,
  hint,
  testId,
  focusKey,
  children,
}: {
  title: string
  hint?: string
  testId?: string
  /** Makes the heading focusable from script, for the focus to land on when the last item above it is deleted. */
  focusKey?: string
  children: ReactNode
}) => {
  const headingId = useId()
  return (
    <Box data-testid={testId} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography
          id={headingId}
          component="h3"
          variant="subtitle1"
          tabIndex={focusKey ? -1 : undefined}
          data-focus-key={focusKey}
          sx={{ fontWeight: 600, fontSize: '1.125rem', outline: 'none' }}
        >
          {title}
        </Typography>
        {hint && (
          <Typography variant="body2" color="text.secondary">
            {hint}
          </Typography>
        )}
      </Box>
      {children}
    </Box>
  )
}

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
  focusKey,
  children,
}: {
  label: string
  tooltip: string
  onClick: () => void
  disabled?: boolean
  testId: string
  /** Lets the button be found again after a re-render that remounted it. */
  focusKey?: string
  children: ReactNode
}) => {
  const button = (
    <IconButton size="small" aria-label={label} onClick={onClick} disabled={disabled} data-testid={testId} data-focus-key={focusKey}>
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
    <Box sx={{ display: 'flex', flexShrink: 0, gap: 0.5 }}>
      {canRenameFolder(folder) && (
        <IconAction
          label={t('myFiles:renameFolderNamed', params)}
          tooltip={t('myFiles:rename')}
          onClick={() => onRename(folder)}
          disabled={disabled}
          testId="my-files-rename-folder"
          focusKey={focusKey.renameFolder(folder.path)}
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
          focusKey={focusKey.deleteFolder(folder.path)}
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
  const narrow = useIsNarrow()
  const columns = (narrow ? 1 : 3) + (actions ? 1 : 0)
  return (
    <Table size="small" aria-label={label} sx={{ '& thead th': { color: 'text.secondary', fontWeight: 600 }, '& th, & td': { px: { xs: 1, sm: 2 } } }}>
      <TableHead>
        <TableRow>
          <TableCell>{t('myFiles:name')}</TableCell>
          {!narrow && <TableCell align="right">{t('myFiles:size')}</TableCell>}
          {!narrow && <TableCell>{t('myFiles:modified')}</TableCell>}
          {actions && <TableCell align="right">{t('myFiles:actions')}</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {files.flatMap((file) => {
          const status = statuses.get(file.path)
          const detail = details?.(file)
          const size = formatBytes(file.size, i18n.language)
          const modified = new Date(file.lastModified).toLocaleString(i18n.language)
          return [
            <TableRow key={file.path} data-testid="my-files-file" data-path={file.path} data-status={status}>
              <TableCell component="th" scope="row" sx={{ wordBreak: 'break-word' }}>
                {stripPrefix ? file.path.slice(stripPrefix.length + 1) : file.path}
                {status && (
                  <Chip
                    size="small"
                    sx={{ ml: 1 }}
                    color={status === 'updated' ? 'info' : 'success'}
                    label={t(status === 'updated' ? 'myFiles:statusUpdated' : 'myFiles:statusAdded')}
                  />
                )}
                {narrow && (
                  <Typography variant="body2" color="text.secondary" data-testid="my-files-file-meta">
                    {size} · {modified}
                  </Typography>
                )}
              </TableCell>
              {!narrow && (
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {size}
                </TableCell>
              )}
              {!narrow && <TableCell sx={{ whiteSpace: 'nowrap' }}>{modified}</TableCell>}
              {actions && <TableCell sx={{ whiteSpace: { sm: 'nowrap' } }}>{actions(file)}</TableCell>}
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
      role="region"
      tabIndex={0}
      aria-label={t('myFiles:noteContent', { name: baseName(path), interpolation: { escapeValue: false } })}
      data-testid="my-files-note-text"
      sx={{
        m: 0,
        p: 1,
        maxHeight: { xs: '50vh', sm: '20rem' },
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

const folderSummary = (t: TFunction, language: string, folder: FolderGroup) => {
  if (!folder.fileCount) return t('myFiles:folderEmpty')
  const size = formatBytes(folder.size, language)
  return folder.fileCount === 1 ? t('myFiles:folderSummaryOne', { size }) : t('myFiles:folderSummary', { files: folder.fileCount, size })
}

const hasContents = (folder: FolderGroup) => folder.files.length > 0 || folder.subfolders.length > 0

const FolderToggle = ({
  folder,
  name,
  summary,
  icon = <FolderOutlined aria-hidden />,
  open,
  onToggle,
  contentId,
}: {
  folder: FolderGroup
  name: string
  summary: string
  icon?: ReactNode
  open: boolean
  onToggle: () => void
  contentId: string
}) => {
  const toggle = <FolderToggleRow folder={folder} name={name} summary={summary} icon={icon} open={open} onToggle={onToggle} contentId={contentId} />

  return <Box sx={{ m: 0, flex: 1, minWidth: 0, display: 'flex', font: 'inherit' }}>{toggle}</Box>
}

const FolderToggleRow = ({
  folder,
  name,
  summary,
  icon,
  open,
  onToggle,
  contentId,
}: {
  folder: FolderGroup
  name: string
  summary: string
  icon: ReactNode
  open: boolean
  onToggle: () => void
  contentId: string
}) => {
  const label = (
    <>
      {icon}
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Box component="span" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
          {name}
        </Box>
        <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.875rem' }}>
          {summary}
        </Box>
      </Box>
    </>
  )
  if (!hasContents(folder))
    return (
      <Box component="span" sx={rowSx}>
        {label}
      </Box>
    )
  return (
    <ButtonBase
      aria-expanded={open}
      aria-controls={open ? contentId : undefined}
      onClick={onToggle}
      data-focus-key={focusKey.toggle(folder.path)}
      sx={{ ...rowSx, '&:hover': { backgroundColor: 'action.hover' }, ...focusIndicatorStyle() }}
    >
      {open ? <ExpandMore fontSize="small" aria-hidden /> : <ChevronRight fontSize="small" aria-hidden />}
      {label}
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

/**
 * An opened folder: its subfolders, each openable in turn, then the files directly in it. A top-level folder's contents
 * fill its card under a dividing line; a subfolder's are indented under it.
 */
const FolderContents = ({
  folder,
  label,
  id,
  topLevel = false,
  ...props
}: FolderContentsProps & { folder: FolderGroup; label: string; id: string; topLevel?: boolean }) => (
  <Box id={id} sx={topLevel ? { borderTop: '1px solid', borderColor: 'divider' } : { pl: { xs: 1.5, sm: 4 }, pb: 1 }}>
    {folder.subfolders.length > 0 && (
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, ...(topLevel && { px: 1.5, py: 1 }) }}>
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
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const contentId = useId()
  return (
    <Box component="li" data-testid="my-files-subfolder" data-folder={folder.path}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <FolderToggle
          folder={folder}
          name={folder.name}
          summary={folderSummary(t, i18n.language, folder)}
          open={open}
          onToggle={() => setOpen((value) => !value)}
          contentId={contentId}
        />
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
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState<string[]>([])
  const isOutputs = folder.name === OUTPUTS_FOLDER
  const isNotes = folder.name === AGENT_NOTES_FOLDER
  const isDefault = folder.name === DEFAULT_FOLDER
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

  let summary = folderSummary(t, i18n.language, folder)
  if (isNotes) {
    summary = !hasFiles ? t('myFiles:notesEmpty') : folder.fileCount === 1 ? t('myFiles:notesCountOne') : t('myFiles:notesCount', { count: folder.fileCount })
  } else if (isDefault) {
    summary = `${t('myFiles:defaultFolderHint')} · ${summary}`
  }
  const icon = isNotes ? <DescriptionOutlined aria-hidden /> : isDefault ? <InsertDriveFileOutlined aria-hidden /> : undefined
  const nameIndent = hasContents(folder) ? '82px' : '50px'

  return (
    <Box
      component="li"
      data-testid="my-files-folder"
      data-folder={folder.name}
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '0.625rem', overflow: 'hidden' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 1.5 }, py: 0.5, px: { xs: 1, sm: 1.5 } }}>
        <FolderToggle folder={folder} name={name} summary={summary} icon={icon} open={open} onToggle={() => setOpen((value) => !value)} contentId={contentId} />
        {!folder.reserved && !isDefault && (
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
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pl: { xs: 1.5, sm: nameIndent }, pr: { xs: 1.5, sm: 2 }, pb: 1 }}>
          {hasFiles && (
            <Button size="small" variant="outlined" onClick={onExportNotes} disabled={disabled} data-testid="my-files-export-notes">
              {t('myFiles:exportNotes')}
            </Button>
          )}
          <Button size="small" variant="outlined" onClick={onImportNotes} disabled={disabled} data-testid="my-files-import-notes">
            {t('myFiles:importNotes')}
          </Button>
        </Box>
      )}
      {open && (
        <FolderContents
          topLevel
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
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5 }}>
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
          focusKey={focusKey.deleteFile(file.path)}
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

const StorageUsage = ({ estimate }: { estimate: StorageEstimate }) => {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const usage = estimate.usage ?? 0
  const quota = estimate.quota ?? 0
  const percent = quota ? Math.min(100, (100 * usage) / quota) : 0
  const text = t('myFiles:storageUsed', { used: formatBytes(usage, i18n.language), quota: formatBytes(quota, i18n.language) })
  return (
    <Box data-testid="my-files-usage" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 1.5 }}>
        <Typography id={headingId} component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>
          {t('myFiles:storageTitle')}
        </Typography>
        <Typography variant="body2">{text}</Typography>
      </Box>
      <Box
        role="meter"
        aria-labelledby={headingId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent * 10) / 10}
        aria-valuetext={text}
        sx={{ height: 10, borderRadius: 999, bgcolor: 'action.hover', border: '1px solid', borderColor: 'text.disabled', overflow: 'hidden' }}
      >
        {/* A sliver stays visible while anything is stored, however small next to the quota. */}
        <Box sx={{ width: `${usage > 0 ? Math.max(percent, 1.5) : 0}%`, height: '100%', bgcolor: 'primary.main' }} />
      </Box>
    </Box>
  )
}

const ClearConfirmDialog = ({
  open,
  userFiles,
  userSize,
  assistantFiles,
  onCancel,
  onConfirm,
}: {
  open: boolean
  userFiles: number
  userSize: number
  assistantFiles: boolean
  onCancel: () => void
  onConfirm: () => void
}) => {
  const { t, i18n } = useTranslation()
  const size = formatBytes(userSize, i18n.language)
  const titleRef = useRef<HTMLHeadingElement>(null)
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      maxWidth="sm"
      fullWidth
      slotProps={{ transition: { onEntered: focusDialogTitle(titleRef) } }}
      data-testid="my-files-clear-dialog"
    >
      <DialogTitle ref={titleRef} tabIndex={-1} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, outline: 'none' }}>
        <Box
          aria-hidden
          sx={{
            width: 40,
            height: 40,
            flex: 'none',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'error.main',
            bgcolor: (theme) => alpha(theme.palette.error.main, 0.1),
          }}
        >
          <DeleteOutline fontSize="small" />
        </Box>
        {t('myFiles:clearConfirmTitle')}
      </DialogTitle>
      <DialogContent>
        <Typography>{t('myFiles:clearConfirmIntro')}</Typography>
        <Box component="ul" sx={{ mt: 1, mb: 1, pl: 3 }}>
          {userFiles > 0 && (
            <li>{userFiles === 1 ? t('myFiles:clearConfirmUserFilesOne', { size }) : t('myFiles:clearConfirmUserFiles', { files: userFiles, size })}</li>
          )}
          {assistantFiles && <li>{t('myFiles:clearConfirmAssistant')}</li>}
        </Box>
        <Typography sx={{ fontWeight: 600 }}>{t('myFiles:clearConfirmWarning')}</Typography>
      </DialogContent>
      <DialogActions sx={{ px: { xs: 2, sm: 3 }, pb: 2.5 }}>
        <Button variant="text" onClick={onCancel}>
          {t('common:cancel')}
        </Button>
        <Button variant="contained" color="error" onClick={onConfirm} data-testid="confirm-dialog-confirm">
          {t('myFiles:clearConfirm')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

const MyFilesContent = ({ store, onOpenFile, onClose }: { store: MyFilesStore; onOpenFile?: (path: string) => void; onClose: () => void }) => {
  const { t } = useTranslation()
  const [entries, setEntries] = useState<MyFilesEntry[] | null>(null)
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean; announced?: boolean } | null>(null)
  const [pendingImport, setPendingImport] = useState<{ name: string; files: NotesZipFile[] } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null)
  const [renaming, setRenaming] = useState<FolderGroup | null>(null)
  // The focus keys (data-focus-key) of the controls to focus once the list has been refreshed, the first found wins.
  const [refocus, setRefocus] = useState<string[] | null>(null)
  const notesZipInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const filesInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const syncTargetRef = useRef<string | null>(null)
  const busy = progress !== null
  const progressId = useId()

  const { userFolders, defaultFolders, rootFiles } = useMemo(() => groupEntries(entries ?? []), [entries])
  const addedFolders = [...userFolders, ...defaultFolders.filter((folder) => !folder.reserved)]
  const assistantFolders = defaultFolders.filter((folder) => folder.reserved)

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
      await requestStoragePersistenceOnce()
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
    } catch {
      setError(true)
      await refresh()
      return
    }
    await refresh()
    // Announced outside the dialog's own status region, which is hidden from screen readers until the confirmation has
    // finished closing.
    const text = t('myFiles:importNotesDone', { files: pending.files.length })
    announceToScreenReader(text)
    setNotice({ text, announced: true })
  }

  const handleClear = async () => {
    setConfirmClear(false)
    setResult(null)
    setNotice(null)
    let cleared = true
    try {
      await store.clear()
      // The text extracted from PDFs is kept outside the tree.
      await getPdfTextCache()?.clear()
      await ensureReservedFolders(store)
    } catch {
      setError(true)
      cleared = false
    }
    await refresh()
    if (!cleared) return
    // The deleted items just disappear from the list. Announced outside the dialog's own status region, which is
    // hidden from screen readers until the confirmation has finished closing.
    const text = t('myFiles:clearedNotice')
    announceToScreenReader(text)
    setNotice({ text, announced: true })
    setRefocus([focusKey.addFiles])
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    setNotice(null)
    const nextFocus = focusAfterDelete(target, { added: addedFolders, assistant: assistantFolders, rootFiles })
    let deleted = true
    try {
      await store.delete(target.path)
    } catch (deleteError) {
      // Already gone, e.g. deleted in another tab: the refresh shows that.
      if (!isMyFilesError(deleteError, 'not_found')) {
        setError(true)
        deleted = false
      }
    }
    await refresh()
    if (!deleted) {
      setRefocus([target.kind === 'directory' ? focusKey.deleteFolder(target.path) : focusKey.deleteFile(target.path)])
      return
    }
    const params = { name: target.name, interpolation: { escapeValue: false } }
    const text = t(target.kind === 'directory' ? 'myFiles:folderDeletedNotice' : 'myFiles:fileDeletedNotice', params)
    announceToScreenReader(text)
    setNotice({ text, announced: true })
    setRefocus(nextFocus)
  }

  const renameFolder = async (folder: FolderGroup, newName: string) => {
    setRenaming(null)
    setNotice(null)
    const newPath = joinPath(parentPath(folder.path), newName)
    let focusPath = newPath
    try {
      await store.rename(folder.path, newPath)
    } catch {
      setError(true)
      focusPath = folder.path
    }
    await refresh()
    setRefocus([focusKey.renameFolder(focusPath)])
  }

  // Moves the focus after a change that removed the control it was on. The closing confirmation keeps the rest of the
  // page aria-hidden until its transition ends, and focus moved there before that is not announced: wait for it.
  useEffect(() => {
    if (!refocus) return
    let timeout: ReturnType<typeof setTimeout> | undefined
    const attempt = (waited: number) => {
      const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-focus-key]'))
      const target = refocus.map((key) => elements.find((element) => element.dataset.focusKey === key)).find((element) => element !== undefined)
      if (!target) return
      if (target.closest('[aria-hidden="true"], [inert]') && waited < REFOCUS_WAIT_LIMIT) {
        timeout = setTimeout(() => attempt(waited + REFOCUS_RETRY_INTERVAL), REFOCUS_RETRY_INTERVAL)
        return
      }
      target.focus()
    }
    attempt(0)
    return () => clearTimeout(timeout)
  }, [refocus])

  const statuses = useMemo(() => resultStatuses(result), [result])
  const hasUserFiles = userFolders.length > 0 || defaultFolders.some((folder) => folder.fileCount) || rootFiles.length > 0
  const addedFileCount = addedFolders.reduce((sum, folder) => sum + folder.fileCount, rootFiles.length)
  const addedSize = addedFolders.reduce((sum, folder) => sum + folder.size, 0) + rootFiles.reduce((sum, file) => sum + file.size, 0)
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
  const folderList = (folders: FolderGroup[]) => (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      {folders.map(folderItem)}
    </Box>
  )

  return (
    <>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, px: { xs: 2, sm: 3 } }}>
        <InfoBox severity="info" sx={{ borderRadius: '0.625rem' }}>
          <AlertTitle component="h3" sx={{ fontWeight: 600 }}>
            {t('myFiles:cacheNoticeTitle')}
          </AlertTitle>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>{t('myFiles:cacheNoticeDevices')}</li>
            <li>{t('myFiles:cacheNoticeEviction')}</li>
            <li>{t('myFiles:cacheNoticeKeep')}</li>
          </Box>
        </InfoBox>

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

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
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
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 1,
            }}
          >
            <Button
              variant="contained"
              disableElevation
              onClick={() => filesInputRef.current?.click()}
              disabled={busy}
              data-testid="my-files-add-files"
              data-focus-key={focusKey.addFiles}
            >
              {t('myFiles:addFiles')}
            </Button>
            <Button variant="outlined" onClick={() => pickFolder(null)} disabled={busy} data-testid="my-files-add-folder">
              {t('myFiles:addFolder')}
            </Button>
            {/* Files cannot be dragged here on a touch screen. */}
            <Typography variant="body2" color="text.secondary" sx={{ '@media (pointer: coarse)': { display: 'none' } }}>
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

          {progress && (
            <Box>
              <Typography id={progressId} variant="body2">
                {t('myFiles:copying', { done: progress.done, total: progress.total })}
              </Typography>
              <LinearProgress variant="determinate" value={progress.total ? (100 * progress.done) / progress.total : 0} aria-labelledby={progressId} />
            </Box>
          )}
          <Box role="status" aria-live="polite" data-testid="my-files-status" sx={{ '&:empty': { mt: -1 } }}>
            {progress && (
              <Box component="span" sx={visuallyHidden}>
                {t('myFiles:copyingStarted')}
              </Box>
            )}
            {notice && !notice.announced && (
              <Typography variant="body2" color={notice.error ? 'error' : undefined}>
                {notice.text}
              </Typography>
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
          {/* Outside the live region: already announced, it would otherwise be read twice. */}
          {notice?.announced && (
            <Typography variant="body2" data-testid="my-files-notice">
              {notice.text}
            </Typography>
          )}
        </Box>

        {entries === null ? (
          <LinearProgress aria-label={t('common:loading')} />
        ) : (
          <>
            <DialogSection title={t('myFiles:addedSection')} testId="my-files-added-folders" focusKey={focusKey.section('added')}>
              {addedFolders.length === 0 && rootFiles.length === 0 && <Typography color="text.secondary">{t('myFiles:empty')}</Typography>}
              {addedFolders.length > 0 && folderList(addedFolders)}
              {rootFiles.length > 0 && (
                <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '0.625rem', overflow: 'hidden' }}>
                  <FileTable
                    files={rootFiles}
                    stripPrefix=""
                    statuses={statuses}
                    label={t('myFiles:looseFiles')}
                    actions={fileActions(t, undefined, { onOpenFile, onDelete: setPendingDelete, disabled: busy })}
                  />
                </Box>
              )}
            </DialogSection>
            {assistantFolders.length > 0 && (
              <DialogSection
                title={t('myFiles:assistantSection')}
                hint={t('myFiles:assistantSectionHint')}
                testId="my-files-assistant-folders"
                focusKey={focusKey.section('assistant')}
              >
                {folderList(assistantFolders)}
              </DialogSection>
            )}
          </>
        )}

        {estimate?.usage !== undefined && estimate.quota !== undefined && <StorageUsage estimate={estimate} />}
      </DialogContent>

      <DialogActions
        sx={{
          px: { xs: 2, sm: 3 },
          py: 1.5,
          gap: 2,
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderTop: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5, maxWidth: '26rem' }}>
          <Button color="error" variant="outlined" onClick={() => setConfirmClear(true)} disabled={busy || !hasUserFiles} data-testid="my-files-clear">
            {t('myFiles:clear')}
          </Button>
        </Box>
        <Button onClick={onClose} data-testid="my-files-close">
          {t('common:close')}
        </Button>
      </DialogActions>

      <ClearConfirmDialog
        open={confirmClear}
        userFiles={addedFileCount}
        userSize={addedSize}
        assistantFiles={assistantFolders.some((folder) => folder.fileCount > 0)}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void handleClear()}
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
  const titleId = useId()
  const introId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const focusTitle = focusDialogTitle(titleRef)
  const narrow = useIsNarrow()
  useEffect(() => {
    if (open) setOpeningFile(false)
  }, [open])

  const openFile = viewer
    ? (path: string) => {
        setOpeningFile(true)
        viewer.open({ path }, 'my_files')
        onClose()
        // The viewer takes the focus while the closing dialog still hides it from screen readers, so that move may not
        // be heard. The announcer waits for the dialog to close.
        announceToScreenReader(t('myFiles:openedNotice', { name: baseName(path) }))
      }
    : undefined

  return (
    <Dialog
      open={open}
      onClose={onClose}
      disableRestoreFocus={openingFile}
      fullWidth
      fullScreen={narrow}
      maxWidth="md"
      aria-labelledby={titleId}
      slotProps={{ transition: { onEntered: focusTitle } }}
      data-testid="my-files-dialog"
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 2.5 }, pb: 0.5 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
            <DialogTitle id={titleId} ref={titleRef} tabIndex={-1} variant="h5" sx={{ p: 0, fontWeight: 700, outline: 'none' }}>
              {t('myFiles:title')}
            </DialogTitle>
            <ExperimentalChip sx={{ ml: 0 }} />
          </Box>
          <Typography id={introId} color="text.secondary">
            {t('myFiles:intro')}
          </Typography>
        </Box>
        <IconButton
          aria-label={t('common:close')}
          aria-describedby={titleId}
          onClick={onClose}
          sx={{ width: 44, height: 44, flex: 'none' }}
          data-testid="my-files-close-icon"
        >
          <Close />
        </IconButton>
      </Box>
      {store ? (
        <MyFilesContent store={store} onOpenFile={openFile} onClose={onClose} />
      ) : (
        <>
          <DialogContent>
            <InfoBox severity="warning">{t('myFiles:unsupported')}</InfoBox>
          </DialogContent>
          <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5 }}>
            <Button onClick={onClose} data-testid="my-files-close">
              {t('myFiles:done')}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  )
}

export default MyFilesDialog
