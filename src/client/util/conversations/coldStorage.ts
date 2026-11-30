import { isOpfsSupported } from '../myFiles/opfsStore'

/**
 * The cold tier of the conversation store: message bodies of older conversations in the Origin Private File System,
 * one file per conversation, `conversations/<id>.json`, holding the same `{ value, messagesVersion }` string as the
 * localStorage body. A separate directory from My files' `my-files/`.
 */
export type ColdStorage = {
  /** The stored body, `null` if there is no file. */
  read(id: string): Promise<string | null>
  write(id: string, raw: string): Promise<void>
  /** Removes the file; a missing file is not an error. */
  remove(id: string): Promise<void>
  /** The ids that have a file. */
  list(): Promise<string[]>
}

export const COLD_DIR = 'conversations'
const SUFFIX = '.json'

// TypeScript's DOM lib only types the async iterators with DOM.AsyncIterable, which this project does not enable.
type IterableDirectory = FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }

const isNotFound = (error: unknown) => (error as { name?: string } | null)?.name === 'NotFoundError'

const fileName = (id: string) => `${id}${SUFFIX}`

export const createOpfsColdStorage = (getRoot: () => Promise<FileSystemDirectoryHandle> = () => navigator.storage.getDirectory()): ColdStorage => {
  let dirPromise: Promise<FileSystemDirectoryHandle> | null = null
  const dir = () => {
    dirPromise ??= getRoot().then((root) => root.getDirectoryHandle(COLD_DIR, { create: true }))
    // A failure (no OPFS after all, a private window) is not remembered, so a later call tries again.
    dirPromise.catch(() => {
      dirPromise = null
    })
    return dirPromise
  }

  return {
    async read(id) {
      try {
        const file = await (await (await dir()).getFileHandle(fileName(id))).getFile()
        return await file.text()
      } catch (error) {
        if (isNotFound(error)) return null
        throw error
      }
    },

    async write(id, raw) {
      const handle = await (await dir()).getFileHandle(fileName(id), { create: true })
      // Safari has no createWritable outside workers.
      if (typeof handle.createWritable !== 'function') throw new Error('OPFS writes are not supported')
      const writable = await handle.createWritable()
      try {
        await writable.write(raw)
      } finally {
        await writable.close()
      }
    },

    async remove(id) {
      try {
        await (await dir()).removeEntry(fileName(id))
      } catch (error) {
        if (!isNotFound(error)) throw error
      }
    },

    async list() {
      const ids: string[] = []
      for await (const name of ((await dir()) as IterableDirectory).keys()) {
        if (name.endsWith(SUFFIX)) ids.push(name.slice(0, -SUFFIX.length))
      }
      return ids
    },
  }
}

/** The cold tier of the app, or `null` without OPFS (everything then stays in localStorage). */
export const defaultColdStorage = (): ColdStorage | null => (isOpfsSupported() ? createOpfsColdStorage() : null)

/** The Web Lock that demotion, promotion and OPFS deletes of conversations run under, so tabs do not interleave them. */
export const CONVERSATIONS_LOCK = 'currechat-conversations'

export type RunExclusive = <T>(fn: () => Promise<T>) => Promise<T>

/** Runs `fn` under the conversations Web Lock, or right away in browsers without Web Locks. */
export const webLock: RunExclusive = (fn) =>
  typeof navigator !== 'undefined' && navigator.locks?.request ? navigator.locks.request(CONVERSATIONS_LOCK, fn) : fn()
