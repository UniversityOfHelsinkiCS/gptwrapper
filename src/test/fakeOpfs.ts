/**
 * An in-memory Origin Private File System for unit tests: the parts of `FileSystemDirectoryHandle` and
 * `FileSystemFileHandle` that the app uses (nested directories, text files, `createWritable`, `removeEntry`, `keys`).
 * `failures` makes reads, writes or removals throw.
 */

type FakeDir = { dirs: Map<string, FakeDir>; files: Map<string, string> }

const domError = (name: string) => Object.assign(new Error(name), { name })

export const createFakeOpfs = () => {
  const failures = { read: false, write: false, remove: false }
  const tree: FakeDir = { dirs: new Map(), files: new Map() }

  const fileHandle = (dir: FakeDir, name: string) => ({
    kind: 'file' as const,
    name,
    async getFile() {
      if (failures.read) throw domError('NotReadableError')
      const data = dir.files.get(name)
      if (data === undefined) throw domError('NotFoundError')
      return { size: data.length, text: async () => data }
    },
    async createWritable() {
      let buffer = ''
      return {
        async write(chunk: string) {
          if (failures.write) throw domError('QuotaExceededError')
          buffer += chunk
        },
        async close() {
          dir.files.set(name, buffer)
        },
      }
    },
  })

  const dirHandle = (dir: FakeDir, name: string): unknown => ({
    kind: 'directory' as const,
    name,
    async getDirectoryHandle(child: string, { create = false } = {}) {
      let found = dir.dirs.get(child)
      if (!found) {
        if (!create) throw domError('NotFoundError')
        found = { dirs: new Map(), files: new Map() }
        dir.dirs.set(child, found)
      }
      return dirHandle(found, child)
    },
    async getFileHandle(child: string, { create = false } = {}) {
      if (!dir.files.has(child)) {
        if (!create) throw domError('NotFoundError')
        dir.files.set(child, '')
      }
      return fileHandle(dir, child)
    },
    async removeEntry(child: string) {
      if (failures.remove) throw domError('NoModificationAllowedError')
      if (!dir.files.delete(child) && !dir.dirs.delete(child)) throw domError('NotFoundError')
    },
    async *keys() {
      yield* [...dir.dirs.keys(), ...dir.files.keys()]
    },
  })

  /** The files of a directory under the root (created empty if missing), by name. */
  const filesOf = (dirName: string) => {
    let dir = tree.dirs.get(dirName)
    if (!dir) {
      dir = { dirs: new Map(), files: new Map() }
      tree.dirs.set(dirName, dir)
    }
    return dir.files
  }

  return {
    root: dirHandle(tree, '') as FileSystemDirectoryHandle,
    getRoot: async () => dirHandle(tree, '') as FileSystemDirectoryHandle,
    filesOf,
    failures,
  }
}
