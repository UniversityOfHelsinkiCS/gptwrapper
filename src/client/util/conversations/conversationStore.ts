import { t as i18nT, type TFunction } from 'i18next'
import { type ClientChatMessage, parseStoredMessages, serializeMessages } from '../../components/ChatV2/messages'
import safeLocalStorage, { type SetItemResult } from '../safeLocalStorage'
import { deriveConversationTitle } from './title'

/**
 * The saved conversations of the full app (plan: `.scratch/conversation-history/plan.md`, section 7). Everything is in
 * this browser: an index of all conversations in localStorage under `chat-conversations`, and the messages of each
 * conversation under `chat-conversation-<id>` in the same `{ value, messagesVersion }` format that `useChatMessages`
 * uses. The list renders from the index alone, synchronously.
 *
 * Several tabs write the same index, so every index write reads it again right before writing and applies its change
 * to what is there now, as a patch to one entry: a rename in one tab and a new message in another both survive.
 * Deleted conversations are kept as tombstones for 30 days so that a tab still showing a deleted conversation cannot
 * bring it back by saving it. Other tabs' writes arrive as `storage` events and are passed on to subscribers.
 *
 * Only the messages of the open conversation are written often (while streaming), and the index is then updated at
 * most every few seconds, so streaming does not rewrite the whole index for every token.
 *
 * A conversation made with `create` is a draft kept in memory until its first message is saved, so starting a new
 * conversation and leaving it empty leaves nothing behind.
 *
 * Writes never throw for a full storage: they return `storage_full` and set `isStorageFull()` until a later write
 * succeeds, and the conversation keeps working in memory. Bodies of older conversations will move to OPFS (the cold
 * tier, `tier: 'cold'`); that is why reading messages has an async form, `loadMessages`, and `readHotMessages` returns
 * `null` for a conversation that is not in localStorage.
 */

export const INDEX_KEY = 'chat-conversations'
export const BODY_KEY_PREFIX = 'chat-conversation-'
const INDEX_VERSION = 1

/** The `courseId` of conversations in the general chat. */
export const GENERAL_COURSE_ID = 'general'

/** Tombstones are kept this long, long enough for any open tab to have seen the deletion. */
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** While messages are saved again and again (streaming), the index's `updatedAt` is moved forward at most this often. */
export const INDEX_TOUCH_INTERVAL_MS = 5000

export type ConversationTier = 'hot' | 'cold'

/** `auto` titles follow the first user message; `user` titles were renamed by hand and are never changed again. */
export type TitleSource = 'auto' | 'user'

/** One conversation in the index. Times are milliseconds since the epoch. */
export type ConversationMeta = {
  id: string
  /** The course the conversation was started in, `general` for the general chat. It always opens there. */
  courseId: string
  /** The course's name when the conversation was started, a label for courses the user no longer has. */
  courseName?: string
  title: string
  titleSource: TitleSource
  createdAt: number
  updatedAt: number
  model: string
  promptId?: string
  promptName?: string
  attachedFolders: string[]
  /** Where the messages are: `hot` in localStorage, `cold` in OPFS. */
  tier: ConversationTier
}

type Tombstone = { id: string; deletedAt: number }

type ConversationIndex = { version: number; entries: ConversationMeta[]; tombstones: Tombstone[] }

export type CreateConversationInput = {
  courseId: string
  courseName?: string
  model: string
  promptId?: string
  promptName?: string
  attachedFolders?: string[]
}

/** What `updateMeta` can change. Setting `title` renames: the title is then never derived again. */
export type ConversationMetaPatch = Partial<Pick<ConversationMeta, 'title' | 'model' | 'promptId' | 'promptName' | 'attachedFolders' | 'courseName'>>

/**
 * - `saved`: written
 * - `skipped`: nothing to write (an empty draft, unchanged messages, or a conversation that does not exist or was deleted)
 * - `storage_full`: localStorage is full, nothing was written
 * - `unavailable`: there is no localStorage, or it refused the write for another reason
 */
export type SaveResult = 'saved' | 'skipped' | 'storage_full' | 'unavailable'

/**
 * - `index`: the list changed (also a draft's meta)
 * - `messages`: the messages of a conversation changed; `external` when another tab wrote them
 * - `status`: `isStorageFull()` changed
 */
export type ConversationStoreEvent = { type: 'index' } | { type: 'messages'; id: string; external: boolean } | { type: 'status' }

export type ConversationStoreListener = (event: ConversationStoreEvent) => void

/** The part of `safeLocalStorage` the store uses. */
export type ConversationStorage = {
  getItem(key: string): string | null
  trySetItem(key: string, value: string): SetItemResult
  removeItem(key: string): unknown
}

export type ConversationStoreOptions = {
  storage?: ConversationStorage
  /** Translates automatic titles (quick action names, the fallback title). */
  t?: TFunction
  now?: () => number
  randomId?: () => string
  /** Where `storage` events come from. */
  eventTarget?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
}

export class ConversationStoreError extends Error {
  constructor(public readonly reason: Exclude<SaveResult, 'saved' | 'skipped'>) {
    super(`Conversation store write failed: ${reason}`)
    this.name = 'ConversationStoreError'
  }
}

export type ConversationStore = ReturnType<typeof createConversationStore>

export const bodyKey = (id: string) => `${BODY_KEY_PREFIX}${id}`

/** The localStorage key prefix of a course's settings, the same as ChatV2's `localStoragePrefix`. */
const coursePrefix = (courseId: string) => (courseId === GENERAL_COURSE_ID ? 'general' : `course-${courseId}`)

/** Where the conversation last open in a course is remembered. */
export const activeConversationKey = (courseId: string) => `${coursePrefix(courseId)}-active-conversation`

const emptyIndex = (): ConversationIndex => ({ version: INDEX_VERSION, entries: [], tombstones: [] })

const isString = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const optionalString = (value: unknown) => (isString(value) ? value : undefined)

/** Reads one index entry, filling in what is missing. Entries without an id, course or times are dropped. */
const parseEntry = (value: unknown): ConversationMeta | null => {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (!isString(raw.id) || !isString(raw.courseId) || !isNumber(raw.createdAt) || !isNumber(raw.updatedAt)) return null
  return {
    id: raw.id,
    courseId: raw.courseId,
    courseName: optionalString(raw.courseName),
    title: isString(raw.title) ? raw.title : '',
    titleSource: raw.titleSource === 'user' ? 'user' : 'auto',
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    model: isString(raw.model) ? raw.model : '',
    promptId: optionalString(raw.promptId),
    promptName: optionalString(raw.promptName),
    attachedFolders: Array.isArray(raw.attachedFolders) ? raw.attachedFolders.filter(isString) : [],
    tier: raw.tier === 'cold' ? 'cold' : 'hot',
  }
}

const parseTombstone = (value: unknown): Tombstone | null => {
  const raw = value as Partial<Tombstone> | null
  return raw && isString(raw.id) && isNumber(raw.deletedAt) ? { id: raw.id, deletedAt: raw.deletedAt } : null
}

const notNull = <T>(value: T | null): value is T => value !== null

/** Parses the stored index. A missing or broken index is an empty one. */
export const parseIndex = (raw: string | null): ConversationIndex => {
  if (!raw) return emptyIndex()
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; entries?: unknown; tombstones?: unknown }
    return {
      version: isNumber(parsed.version) ? parsed.version : INDEX_VERSION,
      entries: Array.isArray(parsed.entries) ? parsed.entries.map(parseEntry).filter(notNull) : [],
      tombstones: Array.isArray(parsed.tombstones) ? parsed.tombstones.map(parseTombstone).filter(notNull) : [],
    }
  } catch {
    return emptyIndex()
  }
}

/** Newest first. */
const byUpdatedAt = (a: ConversationMeta, b: ConversationMeta) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt

/**
 * The index as it is written: one entry per id (the newest `updatedAt` wins), no entries that have a tombstone, and
 * no tombstones older than `TOMBSTONE_TTL_MS`.
 */
const normalizeIndex = (index: ConversationIndex, now: number): ConversationIndex => {
  const tombstones = new Map<string, Tombstone>()
  for (const tombstone of index.tombstones) {
    if (now - tombstone.deletedAt > TOMBSTONE_TTL_MS) continue
    const existing = tombstones.get(tombstone.id)
    if (!existing || existing.deletedAt < tombstone.deletedAt) tombstones.set(tombstone.id, tombstone)
  }
  const entries = new Map<string, ConversationMeta>()
  for (const entry of index.entries) {
    if (tombstones.has(entry.id)) continue
    const existing = entries.get(entry.id)
    if (!existing || existing.updatedAt < entry.updatedAt) entries.set(entry.id, entry)
  }
  return { version: INDEX_VERSION, entries: [...entries.values()], tombstones: [...tombstones.values()] }
}

export const createConversationStore = ({
  storage = safeLocalStorage,
  t = i18nT,
  now = Date.now,
  randomId = () => crypto.randomUUID(),
  eventTarget = typeof window !== 'undefined' ? window : undefined,
}: ConversationStoreOptions = {}) => {
  /** Conversations made with `create` that have no saved message yet. */
  const drafts = new Map<string, ConversationMeta>()
  const listeners = new Set<ConversationStoreListener>()
  let storageFull = false

  // The parsed index is cached by its raw string, so `list()` returns the same array until the index changes, as
  // `useSyncExternalStore` needs, and it is never out of date even without a `storage` event.
  let cachedRaw: string | null | undefined
  let cached: { index: ConversationIndex; sorted: ConversationMeta[]; byId: Map<string, ConversationMeta> } = {
    index: emptyIndex(),
    sorted: [],
    byId: new Map(),
  }

  const emit = (event: ConversationStoreEvent) => {
    for (const listener of [...listeners]) listener(event)
  }

  const setStorageFull = (full: boolean) => {
    if (storageFull === full) return
    storageFull = full
    emit({ type: 'status' })
  }

  const cacheIndex = (raw: string | null, index: ConversationIndex) => {
    cachedRaw = raw
    cached = { index, sorted: [...index.entries].sort(byUpdatedAt), byId: new Map(index.entries.map((entry) => [entry.id, entry])) }
  }

  const readIndex = () => {
    const raw = storage.getItem(INDEX_KEY)
    if (raw !== cachedRaw) cacheIndex(raw, parseIndex(raw))
    return cached
  }

  const isDeleted = (index: ConversationIndex, id: string) => index.tombstones.some((tombstone) => tombstone.id === id)

  /**
   * Reads the index, applies `change` to it and writes it back. `change` returns the same index when there is
   * nothing to write.
   */
  const writeIndex = (change: (index: ConversationIndex) => ConversationIndex): SaveResult => {
    const current = readIndex().index
    const changed = change(current)
    if (changed === current) return 'skipped'
    const next = normalizeIndex(changed, now())
    const raw = JSON.stringify(next)
    const result = storage.trySetItem(INDEX_KEY, raw)
    if (result === 'quota') setStorageFull(true)
    if (result !== 'ok') return result === 'quota' ? 'storage_full' : 'unavailable'
    cacheIndex(raw, next)
    emit({ type: 'index' })
    return 'saved'
  }

  const patchEntry = (id: string, patch: (entry: ConversationMeta) => ConversationMeta | null) =>
    writeIndex((index) => {
      const at = index.entries.findIndex((entry) => entry.id === id)
      if (at === -1) return index
      const updated = patch(index.entries[at])
      if (!updated) return index
      const entries = [...index.entries]
      entries[at] = updated
      return { ...index, entries }
    })

  const removeEntries = (ids: string[]) => {
    const deletedAt = now()
    return writeIndex((index) => ({
      ...index,
      entries: index.entries.filter((entry) => !ids.includes(entry.id)),
      tombstones: [...index.tombstones, ...ids.map((id) => ({ id, deletedAt }))],
    }))
  }

  /** All saved conversations, most recently updated first. The same array is returned until the index changes. */
  const list = (): ConversationMeta[] => readIndex().sorted

  /** A saved conversation or a draft. */
  const get = (id: string): ConversationMeta | undefined => readIndex().byId.get(id) ?? drafts.get(id)

  /** Starts a new conversation. It is a draft, not saved and not in `list()`, until `saveMessages` gets a message. */
  const create = (input: CreateConversationInput): ConversationMeta => {
    const time = now()
    const meta: ConversationMeta = {
      id: randomId(),
      courseId: input.courseId,
      courseName: input.courseName,
      title: '',
      titleSource: 'auto',
      createdAt: time,
      updatedAt: time,
      model: input.model,
      promptId: input.promptId,
      promptName: input.promptName,
      attachedFolders: input.attachedFolders ?? [],
      tier: 'hot',
    }
    drafts.set(meta.id, meta)
    emit({ type: 'index' })
    return meta
  }

  /**
   * Saves the messages of a conversation. The first message saves a draft into the index. Moves `updatedAt`
   * forward and keeps an automatic title up to date with the first user message. Unchanged messages are not
   * written again, so saving what was just loaded does not move the conversation to the top of the list.
   */
  const saveMessages = (id: string, messages: ClientChatMessage[]): SaveResult => {
    const { index, byId } = readIndex()
    if (isDeleted(index, id)) return 'skipped'
    const saved = byId.get(id)
    const meta = saved ?? drafts.get(id)
    if (!meta) return 'skipped'
    if (!saved && messages.length === 0) return 'skipped'

    const key = bodyKey(id)
    const serialized = serializeMessages(messages)
    if (saved && storage.getItem(key) === serialized) return 'skipped'

    const bodyResult = storage.trySetItem(key, serialized)
    if (bodyResult === 'quota') {
      setStorageFull(true)
      return 'storage_full'
    }
    if (bodyResult !== 'ok') return 'unavailable'

    const time = now()
    const title = meta.titleSource === 'auto' ? deriveConversationTitle(messages, t, meta.createdAt) : meta.title

    let indexResult: SaveResult
    if (saved) {
      indexResult = patchEntry(id, (entry) => {
        const entryTitle = entry.titleSource === 'auto' ? title : entry.title
        if (entryTitle === entry.title && time - entry.updatedAt < INDEX_TOUCH_INTERVAL_MS) return null
        return { ...entry, title: entryTitle, updatedAt: Math.max(entry.updatedAt, time) }
      })
    } else {
      indexResult = writeIndex((current) => ({ ...current, entries: [...current.entries, { ...meta, title, updatedAt: time }] }))
      if (indexResult === 'saved') drafts.delete(id)
      // Without an index entry the body could never be found or deleted.
      else storage.removeItem(key)
    }
    if (indexResult === 'storage_full' || indexResult === 'unavailable') return indexResult

    setStorageFull(false)
    emit({ type: 'messages', id, external: false })
    return 'saved'
  }

  /**
   * Changes the meta of a conversation (or a draft) without touching `updatedAt`, so changing the model or renaming
   * does not reorder the list. Setting `title` makes it a user title.
   */
  const updateMeta = (id: string, patch: ConversationMetaPatch): SaveResult => {
    const apply = (entry: ConversationMeta): ConversationMeta => ({
      ...entry,
      ...patch,
      titleSource: patch.title !== undefined ? 'user' : entry.titleSource,
    })
    const draft = drafts.get(id)
    if (draft) {
      drafts.set(id, apply(draft))
      emit({ type: 'index' })
      return 'saved'
    }
    return patchEntry(id, apply)
  }

  /** The messages of a hot conversation (or a draft or unknown id: none). `null` when they are in the cold tier and need `loadMessages`. */
  const readHotMessages = (id: string): ClientChatMessage[] | null => {
    if (get(id)?.tier === 'cold') return null
    return parseStoredMessages(storage.getItem(bodyKey(id)))
  }

  /** The messages of a conversation, from whichever tier they are in. */
  const loadMessages = async (id: string): Promise<ClientChatMessage[]> => readHotMessages(id) ?? []

  /** Deletes conversations permanently, in one index write. Rejects with `ConversationStoreError` if the index could not be written. */
  const deleteMany = async (ids: string[]): Promise<void> => {
    if (!ids.length) return
    const hadDraft = ids.map((id) => drafts.delete(id)).some(Boolean)
    const result = removeEntries(ids)
    if (result === 'storage_full' || result === 'unavailable') throw new ConversationStoreError(result)
    for (const id of ids) storage.removeItem(bodyKey(id))
    if (hadDraft && result === 'skipped') emit({ type: 'index' })
  }

  const deleteConversation = (id: string): Promise<void> => deleteMany([id])

  /** The conversation last open in a course, if it still exists. */
  const getActive = (courseId: string): string | null => {
    const raw = storage.getItem(activeConversationKey(courseId))
    if (!raw) return null
    try {
      const { value } = JSON.parse(raw) as { value?: unknown }
      return isString(value) && get(value) ? value : null
    } catch {
      return null
    }
  }

  /** Remembers the conversation open in a course; `null` forgets it, so the course opens a new conversation. */
  const setActive = (courseId: string, id: string | null) => {
    const key = activeConversationKey(courseId)
    if (id === null) storage.removeItem(key)
    else storage.trySetItem(key, JSON.stringify({ value: id }))
  }

  const isStorageFull = () => storageFull

  const onStorage = (event: Event) => {
    const { key } = event as StorageEvent
    if (key === null || key === INDEX_KEY) emit({ type: 'index' })
    else if (key.startsWith(BODY_KEY_PREFIX)) emit({ type: 'messages', id: key.slice(BODY_KEY_PREFIX.length), external: true })
  }

  /** Listens to changes from this tab and others. Returns the function that stops listening. */
  const subscribe = (listener: ConversationStoreListener) => {
    if (listeners.size === 0) eventTarget?.addEventListener('storage', onStorage)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) eventTarget?.removeEventListener('storage', onStorage)
    }
  }

  return {
    list,
    get,
    create,
    saveMessages,
    updateMeta,
    readHotMessages,
    loadMessages,
    delete: deleteConversation,
    deleteMany,
    getActive,
    setActive,
    isStorageFull,
    subscribe,
  }
}

/** The store of the app. Tests make their own with `createConversationStore`. */
export const conversationStore = createConversationStore()
