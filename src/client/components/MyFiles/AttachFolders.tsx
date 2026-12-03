import AttachFileIcon from '@mui/icons-material/AttachFile'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined'
import SearchIcon from '@mui/icons-material/Search'
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined'
import {
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Chip,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Link,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Popover,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { lazy, Suspense, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_ATTACHED_FILES, MAX_ATTACHED_FOLDERS } from '../../../shared/fileTools'
import { trackFeatureEvent } from '../../util/featureEvents'
import { DEFAULT_FOLDER, isReservedPath, isWithin } from '../../util/myFiles/paths'
import type { MyFilesStore } from '../../util/myFiles/store'
import type { ChatAttachments } from './attachOpenedFolder'
import { folderLabel } from './folderLabel'

const MyFilesDialog = lazy(() => import('./MyFilesDialog'))

/**
 * The student's own top-level folders in My files, which can be attached to a chat (not `Outputs` or `Agent notes`),
 * sorted by name, with `Files` (whose single files can also be picked) last.
 */
export const listAttachableFolders = async (store: MyFilesStore): Promise<string[]> =>
  (await store.list(''))
    .filter((entry) => entry.kind === 'directory' && !isReservedPath(entry.path))
    .map((entry) => entry.name)
    .sort((a, b) => Number(a === DEFAULT_FOLDER) - Number(b === DEFAULT_FOLDER) || a.localeCompare(b))

/** The files in `Files`, which can be attached one by one, as paths sorted by path. */
export const listAttachableFiles = async (store: MyFilesStore): Promise<string[]> =>
  (await store.list(DEFAULT_FOLDER, { recursive: true })).filter((entry) => entry.kind === 'file').map((entry) => entry.path)

/** A file's name as shown in the picker and on its chip: its path inside `Files`. */
const fileLabel = (path: string) => path.slice(DEFAULT_FOLDER.length + 1)

/** Expands a picker row's folder to its files: then only the checkbox checks, and the name opens the files. */
type RowExpand = { expanded: boolean; onToggle: () => void; label: string; controls: string }

/**
 * A picker row: a checkbox labelled with an optional icon and the name. With `expand`, the name is a separate button
 * that shows or hides the folder's files, and the checkbox has its own label.
 */
const PickerRow = ({
  label,
  icon,
  checked,
  indeterminate = false,
  disabled = false,
  onToggle,
  indent = false,
  testId,
  data,
  expand,
}: {
  label: string
  icon?: ReactNode
  checked: boolean
  indeterminate?: boolean
  disabled?: boolean
  onToggle: () => void
  indent?: boolean
  testId: string
  data: Record<string, string>
  expand?: RowExpand
}) => {
  const name = (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      {icon}
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label}
      </Box>
    </Box>
  )
  const checkbox = (
    <Checkbox
      size="small"
      checked={checked}
      indeterminate={indeterminate}
      disabled={expand ? disabled : undefined}
      onChange={onToggle}
      slotProps={{
        input: { 'data-testid': testId, ...(expand && { 'aria-label': label }), ...data } as React.InputHTMLAttributes<HTMLInputElement>,
      }}
    />
  )
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 44, pl: indent ? 5 : 1.5, pr: 1 }}>
      {expand ? (
        <>
          {checkbox}
          <ButtonBase
            onClick={expand.onToggle}
            // The visible name is in the label, so speech input users can say it
            aria-label={expand.label}
            aria-expanded={expand.expanded}
            aria-controls={expand.expanded ? expand.controls : undefined}
            data-testid="attach-files-expand"
            sx={{ flex: 1, minWidth: 0, minHeight: 40, justifyContent: 'space-between', gap: 1, px: 0.5, borderRadius: 1, font: 'inherit', textAlign: 'left' }}
          >
            {name}
            {expand.expanded ? <ExpandLess color="action" aria-hidden /> : <ExpandMore color="action" aria-hidden />}
          </ButtonBase>
        </>
      ) : (
        <FormControlLabel sx={{ m: 0, flex: 1, minWidth: 0 }} disabled={disabled} control={checkbox} label={name} />
      )}
    </Box>
  )
}

/**
 * The chat box's attach button. Its menu has two actions: upload a file from the computer (sent with the next message
 * only), or open a picker of My files folders and single `Files` files, attached to the whole conversation for the
 * agent's file tools. A chip per attachment detaches it. The chips stay for folders and files no longer in My files,
 * so the student sees them.
 */
export const AttachFolders = ({
  store,
  attached,
  onChange,
  onUploadFromComputer,
}: {
  store: MyFilesStore
  attached: ChatAttachments
  onChange: (attached: ChatAttachments) => void
  /** Opens the browser's file picker for a file sent with the next message. */
  onUploadFromComputer: () => void
}) => {
  const { t } = useTranslation()
  const menuId = useId()
  const buttonId = useId()
  const pickerTitleId = useId()
  const filesListId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [folders, setFolders] = useState<string[] | null>(null)
  const [files, setFiles] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [filesExpanded, setFilesExpanded] = useState(false)
  const [manageMounted, setManageMounted] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)

  const openPicker = () => {
    setMenuOpen(false)
    setQuery('')
    setFailed(false)
    setFilesExpanded(attached.files.length > 0)
    Promise.all([listAttachableFolders(store), listAttachableFiles(store).catch(() => [])]).then(
      ([listedFolders, listedFiles]) => {
        setFolders(listedFolders)
        setFiles(listedFiles)
        setPickerOpen(true)
      },
      (error) => {
        console.error('Failed to list My files folders:', error)
        setFolders([])
        setFiles([])
        setFailed(true)
        setPickerOpen(true)
      },
    )
  }

  const openManage = () => {
    setPickerOpen(false)
    setManageMounted(true)
    setManageOpen(true)
  }

  const toggleFolder = (folder: string) => {
    if (attached.folders.includes(folder)) onChange({ ...attached, folders: attached.folders.filter((f) => f !== folder) })
    else if (attached.folders.length < MAX_ATTACHED_FOLDERS) {
      // The single files of the folder are in it now
      onChange({ folders: [...attached.folders, folder], files: attached.files.filter((file) => !isWithin(file, folder)) })
      trackFeatureEvent({ feature: 'my_files', action: 'attach_folder' })
    }
  }

  const toggleFile = (file: string) => {
    if (attached.files.includes(file)) onChange({ ...attached, files: attached.files.filter((f) => f !== file) })
    else if (attached.files.length < MAX_ATTACHED_FILES) {
      onChange({ ...attached, files: [...attached.files, file] })
      trackFeatureEvent({ feature: 'my_files', action: 'attach_file' })
    }
  }

  const defaultFolderAttached = attached.folders.includes(DEFAULT_FOLDER)
  const needle = query.trim().toLocaleLowerCase()
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle)
  const shownFiles = needle ? files.filter((file) => matches(fileLabel(file))) : files
  const shownFolders = (folders ?? []).filter((folder) => !needle || matches(folderLabel(t, folder)) || (folder === DEFAULT_FOLDER && shownFiles.length > 0))
  const showFiles = needle ? shownFiles.length > 0 : filesExpanded

  const folderIcon = <FolderOutlined fontSize="small" color="action" aria-hidden />

  return (
    <>
      <Tooltip title={t('chat:attachFile')} arrow placement="top" describeChild>
        <IconButton
          id={buttonId}
          ref={buttonRef}
          aria-label={t('chat:attachFile')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          onClick={() => setMenuOpen(true)}
          data-testid="attach-button"
        >
          <AttachFileIcon />
        </IconButton>
      </Tooltip>
      <Menu
        id={menuId}
        anchorEl={buttonRef.current}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ list: { 'aria-labelledby': buttonId } }}
      >
        <MenuItem
          onClick={() => {
            setMenuOpen(false)
            onUploadFromComputer()
          }}
          data-testid="upload-from-computer-option"
        >
          <ListItemIcon aria-hidden>
            <UploadFileOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t('myFiles:uploadFromComputer')} secondary={t('myFiles:forThisMessage')} />
        </MenuItem>
        <MenuItem onClick={openPicker} aria-haspopup="dialog" data-testid="attach-from-my-files-option">
          <ListItemIcon aria-hidden>
            <FolderOutlined fontSize="small" color="primary" />
          </ListItemIcon>
          <ListItemText primary={t('myFiles:fromMyFiles')} secondary={t('myFiles:forWholeConversation')} />
        </MenuItem>
      </Menu>
      <Popover
        open={pickerOpen}
        anchorEl={buttonRef.current}
        onClose={() => setPickerOpen(false)}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-labelledby': pickerTitleId,
            sx: { width: 400, maxWidth: 'calc(100vw - 32px)', borderRadius: 3, display: 'flex', flexDirection: 'column' },
            'data-testid': 'attach-picker',
          } as object,
        }}
      >
        <Box sx={{ px: 2.5, pt: 2, pb: 0.5 }}>
          <Typography id={pickerTitleId} component="h2" sx={{ fontSize: '1.125rem', fontWeight: 600 }}>
            {t('myFiles:pickerTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('myFiles:pickerDescription')}
          </Typography>
        </Box>
        {(folders?.length ?? 0) > 0 && (
          <Box sx={{ px: 2.5, py: 1.5 }}>
            <TextField
              fullWidth
              size="small"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('myFiles:search')}
              slotProps={{
                htmlInput: { 'aria-label': t('myFiles:search'), 'data-testid': 'attach-picker-search' },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" aria-hidden />
                    </InputAdornment>
                  ),
                },
              }}
            />
          </Box>
        )}
        <Box sx={{ overflowY: 'auto', maxHeight: 320, pb: 0.5 }}>
          {folders?.length === 0 && (
            <Typography sx={{ px: 2.5, py: 1.5 }} color="text.secondary">
              {t(failed ? 'myFiles:error' : 'myFiles:noFoldersToAttach')}
            </Typography>
          )}
          {(folders?.length ?? 0) > 0 && shownFolders.length === 0 && (
            <Typography sx={{ px: 2.5, py: 1.5 }} color="text.secondary">
              {t('myFiles:noMatches')}
            </Typography>
          )}
          {shownFolders.map((folder) => {
            const folderAttached = attached.folders.includes(folder)
            const disabled = !folderAttached && attached.folders.length >= MAX_ATTACHED_FOLDERS
            if (folder !== DEFAULT_FOLDER) {
              return (
                <PickerRow
                  key={folder}
                  label={folderLabel(t, folder)}
                  icon={folderIcon}
                  checked={folderAttached}
                  disabled={disabled}
                  onToggle={() => toggleFolder(folder)}
                  testId="attach-folder-option"
                  data={{ 'data-folder': folder }}
                />
              )
            }
            const someFiles = attached.files.some((file) => isWithin(file, DEFAULT_FOLDER))
            return (
              <Box key={folder}>
                <PickerRow
                  label={folderLabel(t, folder)}
                  icon={folderIcon}
                  checked={folderAttached}
                  indeterminate={!folderAttached && someFiles}
                  disabled={disabled}
                  onToggle={() => toggleFolder(folder)}
                  testId="attach-folder-option"
                  data={{ 'data-folder': folder }}
                  expand={
                    files.length > 0 && !needle
                      ? {
                          expanded: filesExpanded,
                          onToggle: () => setFilesExpanded((expanded) => !expanded),
                          label: t('myFiles:showFolderFiles', { name: folderLabel(t, folder), interpolation: { escapeValue: false } }),
                          controls: filesListId,
                        }
                      : undefined
                  }
                />
                {showFiles && (
                  <Box id={filesListId} role="group" aria-label={folderLabel(t, folder)}>
                    {shownFiles.map((file) => {
                      const fileAttached = attached.files.includes(file)
                      return (
                        <PickerRow
                          key={file}
                          indent
                          label={fileLabel(file)}
                          // A file of an attached folder is in the chat with the folder
                          checked={defaultFolderAttached || fileAttached}
                          disabled={defaultFolderAttached || (!fileAttached && attached.files.length >= MAX_ATTACHED_FILES)}
                          onToggle={() => toggleFile(file)}
                          testId="attach-file-option"
                          data={{ 'data-file': file }}
                        />
                      )
                    })}
                  </Box>
                )}
              </Box>
            )
          })}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, px: 2.5, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <Link component="button" type="button" variant="body2" onClick={openManage} data-testid="attach-picker-manage">
            {t('myFiles:manageMyFiles')}
          </Link>
          <Button variant="contained" disableElevation onClick={() => setPickerOpen(false)} data-testid="attach-picker-done">
            {t('myFiles:done')}
          </Button>
        </Box>
      </Popover>
      {manageMounted && (
        <Suspense fallback={null}>
          <MyFilesDialog open={manageOpen} onClose={() => setManageOpen(false)} />
        </Suspense>
      )}
      {attached.folders.map((folder) => (
        <Chip
          key={folder}
          sx={{ borderRadius: 100, maxWidth: '14rem' }}
          icon={<FolderOutlined aria-hidden />}
          label={folderLabel(t, folder)}
          onDelete={() => onChange({ ...attached, folders: attached.folders.filter((f) => f !== folder) })}
          aria-label={[t('myFiles:attachedFolder', { name: folderLabel(t, folder), interpolation: { escapeValue: false } }), t('myFiles:detachFolder')].join(
            ', ',
          )}
          data-testid="attached-folder"
          data-folder={folder}
        />
      ))}
      {attached.files.map((file) => (
        <Chip
          key={file}
          sx={{ borderRadius: 100, maxWidth: '14rem' }}
          icon={<InsertDriveFileOutlined aria-hidden />}
          label={fileLabel(file)}
          onDelete={() => onChange({ ...attached, files: attached.files.filter((f) => f !== file) })}
          aria-label={[t('myFiles:attachedFile', { name: fileLabel(file), interpolation: { escapeValue: false } }), t('myFiles:detachFolder')].join(', ')}
          data-testid="attached-file"
          data-file={file}
        />
      ))}
    </>
  )
}

/** The attached folders stored with a chat, cleaned of anything that is not a folder name. */
export const parseStoredFolders = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((folder): folder is string => typeof folder === 'string' && folder.length > 0 && !folder.includes('/')))].slice(
        0,
        MAX_ATTACHED_FOLDERS,
      )
    : []

/** The attached single files stored with a chat: paths in `Files`. */
export const parseStoredFiles = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter((file): file is string => typeof file === 'string' && file.startsWith(`${DEFAULT_FOLDER}/`) && file.length > DEFAULT_FOLDER.length + 1),
        ),
      ].slice(0, MAX_ATTACHED_FILES)
    : []
