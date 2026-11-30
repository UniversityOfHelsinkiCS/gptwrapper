import { baseName, isWithin, normalizePath, splitPath } from './paths'
import { MyFilesError, sniffText, type MyFilesData, type MyFilesEntry, type MyFilesStore, type WriteOptions } from './store'

/**
 * `MyFilesStore` on the Origin Private File System. The tree lives in the OPFS directory `my-files/`. OPFS sets a
 * file's `lastModified` to the time it was written, so the source file's time (what the picker compares) is kept in
 * `my-files.meta.json` next to it, outside the tree. That metadata is written in the background after writes and on
 * `flush()`, under a Web Lock so tabs do not overwrite each other's changes. If it is lost, an entry falls back to the
 * copy's own time, which at worst makes the next sync copy that file again.
 *
 * The metadata also records whether each file looks like text (`MyFilesEntry.text`), in a separate `text` map so that
 * code reading only `files` keeps working. It is sniffed on write, and on the first `stat`/`list` that finds no flag
 * (files written before flags were recorded, or after the metadata was lost).
 */

const ROOT_DIR = 'my-files'
const META_FILE = 'my-files.meta.json'
const META_LOCK = 'currechat-my-files-meta'
const FLUSH_DELAY_MS = 300

type Meta = { files: Record<string, number>; text: Record<string, boolean> }
type MetaOp =
  | { type: 'set'; path: string; lastModified: number; text: boolean }
  /** A lazily sniffed text flag; keeps the file's `lastModified` as it is. */
  | { type: 'text'; path: string; text: boolean }
  | { type: 'delete'; path: string }
  | { type: 'clear' }

const emptyMeta = (): Meta => ({ files: {}, text: {} })

const withoutPath = <T>(record: Record<string, T>, path: string) => Object.fromEntries(Object.entries(record).filter(([key]) => !isWithin(key, path)))

// TypeScript's DOM lib only types the async iterators with DOM.AsyncIterable, which this project does not enable.
type IterableDirectory = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }

export const isOpfsSupported = (): boolean => typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'

const mapError = (error: unknown, path: string, expected: 'file' | 'directory'): unknown => {
  if (error instanceof MyFilesError) return error
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotFoundError') return new MyFilesError('not_found', path)
  if (name === 'TypeMismatchError') return new MyFilesError(expected === 'file' ? 'not_a_file' : 'not_a_directory', path)
  return error
}

const applyOps = (meta: Meta, ops: MetaOp[]): Meta => {
  let result = meta
  for (const op of ops) {
    if (op.type === 'clear') result = emptyMeta()
    else if (op.type === 'set') result = { files: { ...result.files, [op.path]: op.lastModified }, text: { ...result.text, [op.path]: op.text } }
    else if (op.type === 'text') result = { ...result, text: { ...result.text, [op.path]: op.text } }
    else result = { files: withoutPath(result.files, op.path), text: withoutPath(result.text, op.path) }
  }
  return result
}

const isRecordOf = <T>(value: unknown, isT: (item: unknown) => item is T): value is Record<string, T> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isT)

const writeFile = async (handle: FileSystemFileHandle, data: MyFilesData, path: string) => {
  if (typeof handle.createWritable !== 'function') throw new MyFilesError('unsupported', path)
  const writable = await handle.createWritable()
  try {
    await writable.write(data as FileSystemWriteChunkType)
  } finally {
    await writable.close()
  }
}

export const createOpfsStore = (getRoot: () => Promise<FileSystemDirectoryHandle> = () => navigator.storage.getDirectory()): MyFilesStore => {
  let rootPromise: Promise<FileSystemDirectoryHandle> | null = null
  let basePromise: Promise<FileSystemDirectoryHandle> | null = null
  const root = () => (rootPromise ??= getRoot())
  const base = () => (basePromise ??= root().then((dir) => dir.getDirectoryHandle(ROOT_DIR, { create: true })))

  let pending: MetaOp[] = []
  let inFlight: MetaOp[] = []
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  let flushChain: Promise<void> = Promise.resolve()

  const withLock = <T>(fn: () => Promise<T>): Promise<T> =>
    typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(META_LOCK, fn) : fn()

  const readMetaFile = async (): Promise<Meta> => {
    try {
      const file = await (await (await root()).getFileHandle(META_FILE)).getFile()
      const parsed = JSON.parse(await file.text()) as { files?: unknown; text?: unknown }
      return {
        files: isRecordOf(parsed.files, (v): v is number => typeof v === 'number') ? parsed.files : {},
        text: isRecordOf(parsed.text, (v): v is boolean => typeof v === 'boolean') ? parsed.text : {},
      }
    } catch {
      return emptyMeta()
    }
  }

  const readMeta = async () => applyOps(await readMetaFile(), [...inFlight, ...pending])

  const doFlush = async () => {
    if (!pending.length) return
    inFlight = pending
    pending = []
    try {
      await withLock(async () => {
        const { files, text } = applyOps(await readMetaFile(), inFlight)
        const handle = await (await root()).getFileHandle(META_FILE, { create: true })
        await writeFile(handle, JSON.stringify({ version: 1, files, text }), META_FILE)
      })
    } finally {
      inFlight = []
    }
  }

  const flush = () => {
    clearTimeout(flushTimer)
    flushTimer = undefined
    flushChain = flushChain.then(doFlush).catch(() => {})
    return flushChain
  }

  const record = (op: MetaOp) => {
    pending.push(op)
    if (flushTimer === undefined) flushTimer = setTimeout(() => void flush(), FLUSH_DELAY_MS)
  }

  const getDir = async (segments: string[], create: boolean) => {
    let dir = await base()
    for (let i = 0; i < segments.length; i++) {
      try {
        dir = await dir.getDirectoryHandle(segments[i], { create })
      } catch (error) {
        throw mapError(error, segments.slice(0, i + 1).join('/'), 'directory')
      }
    }
    return dir
  }

  const getFileHandle = async (path: string) => {
    const segments = splitPath(path)
    const normalized = segments.join('/')
    if (!segments.length) throw new MyFilesError('not_a_file', normalized)
    const dir = await getDir(segments.slice(0, -1), false)
    try {
      return await dir.getFileHandle(segments[segments.length - 1])
    } catch (error) {
      throw mapError(error, normalized, 'file')
    }
  }

  const fileEntry = async (path: string, file: File, meta: Meta): Promise<MyFilesEntry> => {
    let text = meta.text[path]
    if (text === undefined) {
      text = await sniffText(file)
      record({ type: 'text', path, text })
    }
    return { path, name: baseName(path), kind: 'file', size: file.size, lastModified: meta.files[path] ?? file.lastModified, text }
  }

  const dirEntry = (path: string): MyFilesEntry => ({ path, name: baseName(path), kind: 'directory', size: 0, lastModified: 0 })

  const walk = async (dir: FileSystemDirectoryHandle, dirPath: string, recursive: boolean, meta: Meta, out: MyFilesEntry[]) => {
    for await (const [name, handle] of (dir as IterableDirectory).entries()) {
      const path = dirPath ? `${dirPath}/${name}` : name
      if (handle.kind === 'file') {
        out.push(await fileEntry(path, await (handle as FileSystemFileHandle).getFile(), meta))
      } else {
        out.push(dirEntry(path))
        if (recursive) await walk(handle as FileSystemDirectoryHandle, path, recursive, meta, out)
      }
    }
  }

  const store: MyFilesStore = {
    async list(dir = '', { recursive = false } = {}) {
      const segments = splitPath(dir)
      const handle = await getDir(segments, false)
      const out: MyFilesEntry[] = []
      await walk(handle, segments.join('/'), recursive, await readMeta(), out)
      return out.sort((a, b) => a.path.localeCompare(b.path))
    },

    async stat(path) {
      const segments = splitPath(path)
      const normalized = segments.join('/')
      if (!segments.length) return dirEntry('')
      let parent: FileSystemDirectoryHandle
      try {
        parent = await getDir(segments.slice(0, -1), false)
      } catch (error) {
        if (error instanceof MyFilesError && (error.code === 'not_found' || error.code === 'not_a_directory')) return null
        throw error
      }
      const name = segments[segments.length - 1]
      try {
        const file = await (await parent.getFileHandle(name)).getFile()
        return await fileEntry(normalized, file, await readMeta())
      } catch (error) {
        const mapped = mapError(error, normalized, 'file')
        if (mapped instanceof MyFilesError && mapped.code === 'not_found') return null
        if (!(mapped instanceof MyFilesError && mapped.code === 'not_a_file')) throw mapped
      }
      await parent.getDirectoryHandle(name)
      return dirEntry(normalized)
    },

    async readText(path) {
      return (await (await getFileHandle(path)).getFile()).text()
    },

    async readBytes(path) {
      return new Uint8Array(await (await (await getFileHandle(path)).getFile()).arrayBuffer())
    },

    async write(path: string, data: MyFilesData, options: WriteOptions = {}) {
      const segments = splitPath(path)
      const normalized = segments.join('/')
      if (!segments.length) throw new MyFilesError('not_a_file', normalized)
      const dir = await getDir(segments.slice(0, -1), true)
      let handle: FileSystemFileHandle
      try {
        handle = await dir.getFileHandle(segments[segments.length - 1], { create: true })
      } catch (error) {
        throw mapError(error, normalized, 'file')
      }
      await writeFile(handle, data, normalized)
      const lastModified = options.lastModified ?? Date.now()
      const file = await handle.getFile()
      const text = await sniffText(file)
      record({ type: 'set', path: normalized, lastModified, text })
      return { path: normalized, name: baseName(normalized), kind: 'file', size: file.size, lastModified, text }
    },

    async mkdir(path) {
      await getDir(splitPath(path), true)
    },

    async delete(path) {
      const segments = splitPath(path)
      const normalized = segments.join('/')
      if (!segments.length) throw new MyFilesError('invalid_path', normalized)
      const parent = await getDir(segments.slice(0, -1), false)
      try {
        await parent.removeEntry(segments[segments.length - 1], { recursive: true })
      } catch (error) {
        throw mapError(error, normalized, 'file')
      }
      record({ type: 'delete', path: normalized })
    },

    async rename(from, to) {
      const source = normalizePath(from)
      const target = normalizePath(to)
      if (source === '' || target === '' || isWithin(target, source)) throw new MyFilesError('invalid_path', target)
      const entry = await store.stat(source)
      if (!entry) throw new MyFilesError('not_found', source)
      if (await store.stat(target)) throw new MyFilesError('already_exists', target)
      // OPFS cannot move directories in every browser, so the files are copied and the original deleted. The metadata
      // keeps each file's own lastModified and text flag.
      const entries = entry.kind === 'file' ? [entry] : [entry, ...(await store.list(source, { recursive: true }))]
      for (const item of entries) {
        const segments = splitPath(target + item.path.slice(source.length))
        const path = segments.join('/')
        if (item.kind === 'directory') {
          await getDir(segments, true)
          continue
        }
        const dir = await getDir(segments.slice(0, -1), true)
        const handle = await dir.getFileHandle(segments[segments.length - 1], { create: true })
        await writeFile(handle, await (await getFileHandle(item.path)).getFile(), path)
        record({ type: 'set', path, lastModified: item.lastModified, text: item.text ?? false })
      }
      await store.delete(source)
      await flush()
    },

    async clear() {
      const dir = await base()
      const names: string[] = []
      for await (const [name] of (dir as IterableDirectory).entries()) names.push(name)
      for (const name of names) await dir.removeEntry(name, { recursive: true })
      pending = [{ type: 'clear' }]
      await flush()
    },

    flush,
  }
  return store
}

let defaultStore: MyFilesStore | null = null

/** The app's My files store, or null when the browser has no OPFS. */
export const getMyFilesStore = (): MyFilesStore | null => {
  if (!isOpfsSupported()) return null
  return (defaultStore ??= createOpfsStore())
}
