import { parentPath, topLevelFolder } from '../../util/myFiles/paths'

/**
 * `data-focus-key` values of the My files dialog's controls, to find one again after the list has been re-rendered
 * (a deleted or renamed item remounts its neighbours' rows).
 */
export const focusKey = {
  renameFolder: (path: string) => `rename:${path}`,
  deleteFolder: (path: string) => `delete-folder:${path}`,
  deleteFile: (path: string) => `delete-file:${path}`,
  toggle: (path: string) => `toggle:${path}`,
  section: (section: 'added' | 'assistant') => `section:${section}`,
  addFiles: 'add-files',
}

/** The parts of a listed folder that decide where the focus goes. */
export interface FocusFolder {
  path: string
  files: { path: string }[]
  subfolders: FocusFolder[]
}

const findFolder = (folders: FocusFolder[], path: string): FocusFolder | undefined => {
  for (const folder of folders) {
    if (folder.path === path) return folder
    if (path.startsWith(`${folder.path}/`)) return findFolder(folder.subfolders, path)
  }
  return undefined
}

/** The items after and before `path` in `items`: where the focus goes when it is deleted. */
const neighbours = <T extends { path: string }>(items: T[], path: string) => {
  const index = items.findIndex((item) => item.path === path)
  if (index === -1) return []
  return [items[index + 1], items[index - 1]].filter((item): item is T => item !== undefined)
}

/**
 * Where the focus goes once `target` has been deleted, as focus keys in order of preference: the next item in the same
 * list (so that the user can go on deleting), else the previous one; then the folder it was in, by its toggle (or its
 * delete button, as an emptied folder has no toggle), and that folder's parents; last the section heading.
 */
export const focusAfterDelete = (
  target: { path: string; kind: 'file' | 'directory' },
  { added, assistant, rootFiles }: { added: FocusFolder[]; assistant: FocusFolder[]; rootFiles: { path: string }[] },
): string[] => {
  const parent = parentPath(target.path)
  const parentFolder = parent ? findFolder([...added, ...assistant], parent) : undefined
  const keys: string[] = []

  if (target.kind === 'file') {
    const siblings = parent ? parentFolder?.files ?? [] : rootFiles
    keys.push(...neighbours(siblings, target.path).map((file) => focusKey.deleteFile(file.path)))
  } else {
    const siblings = parent ? parentFolder?.subfolders ?? [] : added
    keys.push(...neighbours(siblings, target.path).map((folder) => focusKey.deleteFolder(folder.path)))
  }

  for (let path = parent; path; path = parentPath(path)) keys.push(focusKey.toggle(path), focusKey.deleteFolder(path))

  const top = topLevelFolder(target.path)
  keys.push(focusKey.section(parent && assistant.some((folder) => folder.path === top) ? 'assistant' : 'added'))
  return keys
}
