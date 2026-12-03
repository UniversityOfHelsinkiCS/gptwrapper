import CheckBox from '@mui/icons-material/CheckBox'
import CheckBoxOutlineBlank from '@mui/icons-material/CheckBoxOutlineBlank'
import ChevronRight from '@mui/icons-material/ChevronRight'
import CloseIcon from '@mui/icons-material/Close'
import CreateNewFolderOutlined from '@mui/icons-material/CreateNewFolderOutlined'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined'
import { Chip, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material'
import { useId, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_ATTACHED_FILES, MAX_ATTACHED_FOLDERS } from '../../../shared/fileTools'
import { trackFeatureEvent } from '../../util/featureEvents'
import { DEFAULT_FOLDER, isReservedPath, isWithin } from '../../util/myFiles/paths'
import type { MyFilesStore } from '../../util/myFiles/store'
import type { ChatAttachments } from './attachOpenedFolder'
import { folderLabel } from './folderLabel'

/**
 * The student's own top-level folders in My files, which can be attached to a chat (not `Outputs` or `Agent notes`),
 * sorted by name, with `Files` (which opens the submenu of single files) last.
 */
export const listAttachableFolders = async (store: MyFilesStore): Promise<string[]> =>
  (await store.list(''))
    .filter((entry) => entry.kind === 'directory' && !isReservedPath(entry.path))
    .map((entry) => entry.name)
    .sort((a, b) => Number(a === DEFAULT_FOLDER) - Number(b === DEFAULT_FOLDER) || a.localeCompare(b))

/** The files in `Files`, which can be attached one by one, as paths sorted by path. */
export const listAttachableFiles = async (store: MyFilesStore): Promise<string[]> =>
  (await store.list(DEFAULT_FOLDER, { recursive: true })).filter((entry) => entry.kind === 'file').map((entry) => entry.path)

/** A file's name as shown in the menu and on its chip: its path inside `Files`. */
const fileLabel = (path: string) => path.slice(DEFAULT_FOLDER.length + 1)

const checkIcon = (checked: boolean) => (
  <ListItemIcon aria-hidden>{checked ? <CheckBox fontSize="small" /> : <CheckBoxOutlineBlank fontSize="small" />}</ListItemIcon>
)

/**
 * Attaches My files folders and single files to the chat, for the agent's file tools: a button with a menu of the
 * folders, and a chip per attachment to detach it. `Files` (where single picked files go) opens a submenu where
 * either the whole folder or single files can be picked. The chips stay for folders and files no longer in My files,
 * so the student sees them.
 */
export const AttachFolders = ({
  store,
  attached,
  onChange,
}: {
  store: MyFilesStore
  attached: ChatAttachments
  onChange: (attached: ChatAttachments) => void
}) => {
  const { t } = useTranslation()
  const menuId = useId()
  const buttonId = useId()
  const subMenuId = useId()
  const subMenuItemId = useId()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [subAnchor, setSubAnchor] = useState<HTMLElement | null>(null)
  const [folders, setFolders] = useState<string[] | null>(null)
  const [files, setFiles] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filesFailed, setFilesFailed] = useState(false)

  const openMenu = (element: HTMLElement) => {
    setAnchor(element)
    setFailed(false)
    listAttachableFolders(store).then(setFolders, (error) => {
      console.error('Failed to list My files folders:', error)
      setFolders([])
      setFailed(true)
    })
  }

  const closeMenu = () => {
    setSubAnchor(null)
    setAnchor(null)
  }

  const openSubMenu = (element: HTMLElement) => {
    setSubAnchor(element)
    setFilesFailed(false)
    listAttachableFiles(store).then(setFiles, (error) => {
      console.error('Failed to list My files files:', error)
      setFiles([])
      setFilesFailed(true)
    })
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
  const defaultFolderFileCount = attached.files.filter((file) => isWithin(file, DEFAULT_FOLDER)).length

  // The submenu opens to the right, so ArrowLeft goes back to the folder list, like Escape
  const onSubMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSubAnchor(null)
    }
  }

  return (
    <>
      <Tooltip title={t('myFiles:attachFolders')} arrow placement="top" describeChild>
        <IconButton
          id={buttonId}
          aria-label={t('myFiles:attachFolders')}
          aria-haspopup="menu"
          aria-expanded={!!anchor}
          aria-controls={anchor ? menuId : undefined}
          onClick={(event) => openMenu(event.currentTarget)}
          data-testid="attach-folders-button"
        >
          <CreateNewFolderOutlined />
        </IconButton>
      </Tooltip>
      <Menu id={menuId} anchorEl={anchor} open={!!anchor && folders !== null} onClose={closeMenu} slotProps={{ list: { 'aria-labelledby': buttonId } }}>
        {folders?.length === 0 && (
          <MenuItem disabled>
            <ListItemText>{t(failed ? 'myFiles:error' : 'myFiles:noFoldersToAttach')}</ListItemText>
          </MenuItem>
        )}
        {folders?.map((folder) => {
          const folderAttached = attached.folders.includes(folder)
          if (folder === DEFAULT_FOLDER) {
            return (
              <MenuItem
                key={folder}
                id={subMenuItemId}
                aria-haspopup="menu"
                aria-expanded={!!subAnchor}
                aria-controls={subAnchor ? subMenuId : undefined}
                onClick={(event) => openSubMenu(event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight') {
                    event.preventDefault()
                    openSubMenu(event.currentTarget)
                  }
                }}
                selected={!!subAnchor}
                data-testid="attach-folder-option"
                data-folder={folder}
              >
                {/* No checkbox: this item only opens the submenu, where the whole folder or single files are picked */}
                <ListItemIcon aria-hidden>
                  <FolderOutlined fontSize="small" color="primary" />
                </ListItemIcon>
                <ListItemText
                  primary={folderLabel(t, folder)}
                  secondary={
                    folderAttached
                      ? t('myFiles:wholeFolderAttached')
                      : defaultFolderFileCount > 0
                        ? t('myFiles:filesAttachedCount', { count: defaultFolderFileCount })
                        : undefined
                  }
                />
                <ChevronRight fontSize="small" aria-hidden sx={{ ml: 1 }} />
              </MenuItem>
            )
          }
          return (
            <MenuItem
              key={folder}
              role="menuitemcheckbox"
              aria-checked={folderAttached}
              onClick={() => toggleFolder(folder)}
              disabled={!folderAttached && attached.folders.length >= MAX_ATTACHED_FOLDERS}
              data-testid="attach-folder-option"
              data-folder={folder}
            >
              {checkIcon(folderAttached)}
              <ListItemText>{folderLabel(t, folder)}</ListItemText>
            </MenuItem>
          )
        })}
        {/* Selecting a folder keeps the menu open, so touch screen reader users (TalkBack) need an explicit way out */}
        <Divider />
        <MenuItem onClick={closeMenu} aria-describedby={buttonId} data-testid="attach-folders-close">
          <ListItemIcon aria-hidden>
            <CloseIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common:close')}</ListItemText>
        </MenuItem>
      </Menu>
      <Menu
        id={subMenuId}
        anchorEl={subAnchor}
        open={!!subAnchor && files !== null}
        onClose={() => setSubAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ list: { 'aria-labelledby': subMenuItemId, onKeyDown: onSubMenuKeyDown } }}
        data-testid="attach-files-menu"
      >
        <MenuItem
          role="menuitemcheckbox"
          aria-checked={defaultFolderAttached}
          onClick={() => toggleFolder(DEFAULT_FOLDER)}
          disabled={!defaultFolderAttached && attached.folders.length >= MAX_ATTACHED_FOLDERS}
          data-testid="attach-whole-folder-option"
        >
          {checkIcon(defaultFolderAttached)}
          <ListItemText>{t('myFiles:wholeFolder')}</ListItemText>
        </MenuItem>
        <Divider />
        {files?.length === 0 && (
          <MenuItem disabled>
            <ListItemText>{t(filesFailed ? 'myFiles:error' : 'myFiles:noFilesInFolder')}</ListItemText>
          </MenuItem>
        )}
        {files?.map((file) => {
          const fileAttached = attached.files.includes(file)
          return (
            <MenuItem
              key={file}
              role="menuitemcheckbox"
              // A file of an attached folder is in the chat with the folder
              aria-checked={defaultFolderAttached || fileAttached}
              onClick={() => toggleFile(file)}
              disabled={defaultFolderAttached || (!fileAttached && attached.files.length >= MAX_ATTACHED_FILES)}
              data-testid="attach-file-option"
              data-file={file}
            >
              {checkIcon(defaultFolderAttached || fileAttached)}
              <ListItemText slotProps={{ primary: { noWrap: true, sx: { maxWidth: '20rem' } } }}>{fileLabel(file)}</ListItemText>
            </MenuItem>
          )
        })}
      </Menu>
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
