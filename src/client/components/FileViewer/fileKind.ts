import type { MyFilesEntry } from '../../util/myFiles/store'

/** The kinds of My files files the viewer can show. */
export type ViewerFileKind = 'markdown' | 'text' | 'pdf'

/** Text files larger than this are not rendered (about 5 MB). */
export const MAX_VIEWER_TEXT_BYTES = 5 * 1024 * 1024

const extensionOf = (path: string) => path.toLowerCase().match(/\.([^./]+)$/)?.[1]

/**
 * How the viewer shows the file at `path`, by its extension: PDFs and Markdown by theirs, everything else as plain text.
 * Whether a file can be shown at all needs its entry; see `viewerFileKind`.
 */
export const viewerFileFormat = (path: string): ViewerFileKind => {
  const extension = extensionOf(path)
  if (extension === 'pdf') return 'pdf'
  if (extension === 'md') return 'markdown'
  return 'text'
}

/**
 * The viewer kind for a My files entry, or null when the viewer cannot show it: PDFs by extension, and any file that
 * looks like UTF-8 text (`entry.text`), as Markdown when it ends in `.md` and as plain text otherwise (code, CSV, ...).
 */
export const viewerFileKind = (entry: Pick<MyFilesEntry, 'path' | 'kind' | 'text'>): ViewerFileKind | null => {
  if (entry.kind !== 'file') return null
  const format = viewerFileFormat(entry.path)
  if (format === 'pdf') return 'pdf'
  return entry.text ? format : null
}
