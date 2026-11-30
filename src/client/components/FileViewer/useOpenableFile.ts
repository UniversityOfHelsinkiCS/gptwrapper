import { useEffect, useState } from 'react'
import { useMyFilesStore } from '../MyFiles/MyFilesStoreContext'
import { useFileViewer, type FileViewerControls } from './FileViewerContext'
import { viewerFileKind } from './fileKind'

/**
 * The viewer's `open` when the file at `path` can be opened in it: the viewer is available here and the file is in My
 * files and is one it can show (`viewerFileKind`: PDF or text). Null otherwise, and while that is being checked. No
 * path, no file.
 */
export const useOpenableFile = (path: string | null | undefined): FileViewerControls['open'] | null => {
  const store = useMyFilesStore()
  const open = useFileViewer()?.open
  const [viewable, setViewable] = useState<string | null>(null)
  useEffect(() => {
    setViewable(null)
    if (!store || !open || !path) return
    let cancelled = false
    store.stat(path).then(
      (entry) => !cancelled && entry && viewerFileKind(entry) && setViewable(path),
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [store, open, path])
  return open && path && viewable === path ? open : null
}
