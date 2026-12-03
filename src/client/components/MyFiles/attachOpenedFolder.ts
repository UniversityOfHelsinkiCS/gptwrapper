import { useEffect, useRef } from 'react'
import { type TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { MAX_ATTACHED_FILES, MAX_ATTACHED_FOLDERS } from '../../../shared/fileTools'
import { baseName, DEFAULT_FOLDER, isReservedPath, normalizePath, splitPath, topLevelFolder } from '../../util/myFiles/paths'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import type { FileViewerControls } from '../FileViewer/FileViewerContext'
import { folderLabel } from './folderLabel'

/** What is attached to a chat: top-level My files folders, and single files of the `Files` folder. */
export type ChatAttachments = { folders: string[]; files: string[] }

/** One folder or file to attach. */
export type Attachment = { kind: 'folder' | 'file'; path: string }

/**
 * What to attach to the chat when the user opens `path` in the viewer, so that the agent can read it: the file itself
 * when it is in `Files` (single unrelated files), otherwise its top-level folder. None for a file at the root, in
 * `Outputs/` or `Agent notes/` (always visible to the agent), one already attached, or when the list is full.
 */
export const attachmentFor = (path: string, attached: ChatAttachments): Attachment | null => {
  if (splitPath(path).length < 2 || isReservedPath(path)) return null
  const folder = topLevelFolder(path)
  if (attached.folders.includes(folder)) return null
  if (folder === DEFAULT_FOLDER) {
    const file = normalizePath(path)
    if (attached.files.includes(file) || attached.files.length >= MAX_ATTACHED_FILES) return null
    return { kind: 'file', path: file }
  }
  if (attached.folders.length >= MAX_ATTACHED_FOLDERS) return null
  return { kind: 'folder', path: folder }
}

export const withAttachment = (attached: ChatAttachments, { kind, path }: Attachment): ChatAttachments =>
  kind === 'folder' ? { ...attached, folders: [...attached.folders, path] } : { ...attached, files: [...attached.files, path] }

/**
 * The attachments for the files of `paths` (the files quoted in a message), in order and without repeats, as many as
 * fit next to `attached`.
 */
export const attachmentsFor = (paths: readonly string[], attached: ChatAttachments): Attachment[] =>
  paths.reduce<Attachment[]>((added, path) => {
    const next = attachmentFor(path, added.reduce(withAttachment, attached))
    return next ? [...added, next] : added
  }, [])

/** Tells screen reader users that a folder or file was attached to the chat. */
export const announceAttached = (t: TFunction, { kind, path }: Attachment) =>
  announceToScreenReader(
    kind === 'folder'
      ? t('myFiles:folderAttachedOnOpen', { name: folderLabel(t, path), interpolation: { escapeValue: false } })
      : t('myFiles:fileAttachedOnOpen', { name: baseName(path), interpolation: { escapeValue: false } }),
  )

/**
 * Attaches what each file the user opens in the viewer needs (from My files, a quote card or an agent tool link), and
 * announces it. Only user opens count (`focusOnOpen`): a file restored on load or on switching back to a chat was
 * opened, and attached, before, and something detached since stays detached.
 */
export const useAttachOpenedFolder = (viewer: FileViewerControls | null, attached: ChatAttachments, setAttached: (attached: ChatAttachments) => void) => {
  const { t } = useTranslation()
  const latest = useRef({ attached, setAttached, t })
  latest.current = { attached, setAttached, t }
  const handled = useRef<FileViewerControls['target']>(null)
  const target = viewer?.target ?? null
  const userOpened = !!viewer?.focusOnOpen

  useEffect(() => {
    // Every `open()` makes a new target, so one already handled is the same open seen again.
    if (!target || !userOpened || handled.current === target) return
    handled.current = target
    const { attached, setAttached, t } = latest.current
    const attachment = attachmentFor(target.path, attached)
    if (!attachment) return
    setAttached(withAttachment(attached, attachment))
    announceAttached(t, attachment)
  }, [target, userOpened])
}
