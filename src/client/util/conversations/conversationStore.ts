import { t as i18nT, type TFunction } from 'i18next'
import { type ClientChatMessage, parseStoredMessages, serializeMessages } from '../../components/ChatV2/messages'
import safeLocalStorage, { type SetItemResult } from '../safeLocalStorage'
import { requestStoragePersistenceOnce } from '../storagePersistence'
import { type ColdStorage, defaultColdStorage, type RunExclusive, webLock } from './coldStorage'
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
 * succeeds, and the conversation keeps working in memory.
 *
 * Tiers: the bodies of the `HOT_LIMIT` most recently updated conversations are in localStorage (hot), the rest in OPFS
 * (cold, `coldStorage.ts`), so localStorage does not fill up and the open conversation is read and written
 * synchronously. The open conversations (`markOpen`) are never moved to the cold tier. Moves between the tiers run in
 * the background under a Web Lock, in an order that can leave a duplicate but never lose a conversation:
 * - demotion: write the OPFS file, mark the entry cold, remove the localStorage body
 * - promotion (`openMessages`): write the localStorage body, mark the entry hot, remove the OPFS file
 * `maintainTiers` (at app start) repairs what an interrupted move left behind and moves extra conversations to OPFS.
 * A full localStorage moves conversations to OPFS early and retries the save (`pending`) before reporting
 * `storage_full`. Without OPFS everything stays in localStorage.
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

/** How many conversations keep their messages in localStorage (plus any open one beyond that). */
export const HOT_LIMIT = 5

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
  /** Single files of My files `Files` attached to the chat. Missing in conversations stored before there were any. */
  attachedFiles?: string[]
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
  attachedFiles?: string[]
}

/** What `updateMeta` can change. Setting `title` renames: the title is then never derived again. */
export type ConversationMetaPatch = Partial<
  Pick<ConversationMeta, 'title' | 'model' | 'promptId' | 'promptName' | 'attachedFolders' | 'attachedFiles' | 'courseName'>
>

/**
 * - `saved`: written
 * - `skipped`: nothing to write (an empty draft, unchanged messages, or a conversation that does not exist or was deleted)
 * - `storage_full`: localStorage is full, nothing was written
 * - `unavailable`: there is no localStorage, or it refused the write for another reason
 * - `pending`: localStorage was full; older conversations are being moved to OPFS and the save is retried after that
 *   (with the newest messages saved by then). `isStorageFull()` is set if that does not help.
 */
export type SaveResult = 'saved' | 'skipped' | 'storage_full' | 'unavailable' | 'pending'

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
  /** The cold tier, `null` for none (no OPFS). */
  cold?: ColdStorage | null
  /** Runs tier moves exclusively across tabs (the Web Lock). */
  lock?: RunExclusive
  /** Called the first time something is moved to the cold tier. */
  requestPersistence?: () => unknown
}

export class ConversationStoreError extends Error {
  constructor(public readonly reason: Exclude<SaveResult, 'saved' | 'skipped' | 'pending'>) {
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
    ...(Array.isArray(raw.attachedFiles) ? { attachedFiles: raw.attachedFiles.filter(isString) } : {}),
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
  cold = defaultColdStorage(),
  lock = webLock,
  requestPersistence = requestStoragePersistenceOnce,
}: ConversationStoreOptions = {}) => {
  /** Conversations made with `create` that have no saved message yet. */
  const drafts = new Map<string, ConversationMeta>()
  const listeners = new Set<ConversationStoreListener>()
  let storageFull = false
  /** Open conversations (`markOpen`), counted, never demoted. */
  const openIds = new Map<string, number>()
  /** Saves that did not fit, waiting for demotions to make room; the newest messages per conversation. */
  const pendingSaves = new Map<string, ClientChatMessage[]>()
  let reliefRunning = false
  let demotionQueued = false
  /** Set when an OPFS write fails (OPFS full, or no writable files as in Safari): no more demotions in this session. */
  let coldWritesFailed = false
  let persistenceRequested = false

  // Tier moves run one at a time in this tab, and under the Web Lock across tabs. Nothing run here may call
  // `exclusive` again (it would wait for itself).
  let chain: Promise<unknown> = Promise.resolve()
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(() => lock(fn))
    chain = run.catch(() => {})
    return run
  }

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
  const writeIndex = (change: (index: ConversationIndex) => ConversationIndex, quiet = false): SaveResult => {
    const current = readIndex().index
    const changed = change(current)
    if (changed === current) return 'skipped'
    const next = normalizeIndex(changed, now())
    const raw = JSON.stringify(next)
    const result = storage.trySetItem(INDEX_KEY, raw)
    if (result === 'quota' && !quiet) setStorageFull(true)
    if (result !== 'ok') return result === 'quota' ? 'storage_full' : 'unavailable'
    cacheIndex(raw, next)
    emit({ type: 'index' })
    return 'saved'
  }

  /** `quiet`: a full storage is not reported (`isStorageFull`); tier moves fail quietly and are tried again later. */
  const patchEntry = (id: string, patch: (entry: ConversationMeta) => ConversationMeta | null, quiet = false) =>
    writeIndex((index) => {
      const at = index.entries.findIndex((entry) => entry.id === id)
      if (at === -1) return index
      const updated = patch(index.entries[at])
      if (!updated) return index
      const entries = [...index.entries]
      entries[at] = updated
      return { ...index, entries }
    }, quiet)

  const setTier = (id: string, from: ConversationTier, to: ConversationTier) =>
    patchEntry(id, (entry) => (entry.tier === from ? { ...entry, tier: to } : null), true)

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
      ...(input.attachedFiles?.length ? { attachedFiles: input.attachedFiles } : {}),
      tier: 'hot',
    }
    drafts.set(meta.id, meta)
    emit({ type: 'index' })
    return meta
  }

  const canDemote = () => cold !== null && !coldWritesFailed

  /**
   * The hot conversation to move to the cold tier next: the least recently updated one that is not open (nor in
   * `keep`). Without `force` only while more than `HOT_LIMIT` are hot (open ones count, but are never picked).
   */
  const pickDemotion = (keep: string[], force: boolean): ConversationMeta | null => {
    const hot = list().filter((entry) => entry.tier === 'hot')
    const candidates = hot.filter((entry) => !openIds.has(entry.id) && !keep.includes(entry.id))
    if (!candidates.length) return null
    const allowed = force ? 0 : Math.max(0, HOT_LIMIT - (hot.length - candidates.length))
    return candidates.length > allowed ? candidates[candidates.length - 1] : null
  }

  /** Moves one conversation to the cold tier (run under `exclusive`). False when it was not moved. */
  const demote = async (id: string): Promise<boolean> => {
    if (!cold) return false
    const key = bodyKey(id)
    const raw = storage.getItem(key)
    try {
      await cold.write(id, raw ?? serializeMessages([]))
    } catch {
      coldWritesFailed = true
      return false
    }
    // From here on nothing is awaited, so this tab cannot change the conversation in between.
    if (storage.getItem(key) !== raw) return false
    const entry = readIndex().byId.get(id)
    if (!entry) {
      await cold.remove(id).catch(() => {})
      return true
    }
    if (entry.tier !== 'hot' || openIds.has(id)) return false
    if (setTier(id, 'hot', 'cold') !== 'saved') return false
    storage.removeItem(key)
    if (!persistenceRequested) {
      persistenceRequested = true
      void requestPersistence()
    }
    return true
  }

  /** Moves conversations to the cold tier until at most `HOT_LIMIT` (and the open ones) are hot. */
  const demoteExtra = async () => {
    for (let entry = pickDemotion([], false); entry && canDemote(); entry = pickDemotion([], false)) {
      if (!(await demote(entry.id))) return
    }
  }

  const scheduleDemotion = () => {
    if (!canDemote() || demotionQueued || !pickDemotion([], false)) return
    demotionQueued = true
    void exclusive(async () => {
      demotionQueued = false
      await demoteExtra()
    }).catch(() => {})
  }

  /** Removes the OPFS file of a conversation that was saved hot while it was cold. */
  const scheduleColdRemoval = (id: string) => {
    if (!cold) return
    void exclusive(async () => {
      if (readIndex().byId.get(id)?.tier !== 'cold') await cold.remove(id)
    }).catch(() => {})
  }

  /** Retries the saves in `pendingSaves`, moving conversations to the cold tier until they fit. */
  const relieve = async () => {
    for (let next = pendingSaves.keys().next(); !next.done; next = pendingSaves.keys().next()) {
      const id = next.value
      // A save of this conversation made meanwhile replaces the messages, or removes them when it was written.
      for (let messages = pendingSaves.get(id); messages; messages = pendingSaves.get(id)) {
        if (writeMessages(id, messages, 'silent') !== 'storage_full') {
          pendingSaves.delete(id)
          break
        }
        const victim = canDemote() ? pickDemotion([id], true) : null
        if (!victim || !(await demote(victim.id))) {
          pendingSaves.delete(id)
          setStorageFull(true)
          break
        }
      }
    }
  }

  const startRelief = () => {
    if (reliefRunning) return
    reliefRunning = true
    void exclusive(relieve)
      .catch(() => {
        pendingSaves.clear()
        setStorageFull(true)
      })
      .finally(() => {
        reliefRunning = false
        if (pendingSaves.size) startRelief()
      })
  }

  /**
   * - `relieve`: a full localStorage starts demotions and a retry (`pending`), if there is anything to demote
   * - `report`: a full localStorage is `storage_full`
   * - `silent`: like `report` without setting `isStorageFull()` (the retry does that when it gives up)
   */
  type OnFull = 'relieve' | 'report' | 'silent'

  const writeMessages = (id: string, messages: ClientChatMessage[], onFull: OnFull): SaveResult => {
    const { index, byId } = readIndex()
    if (isDeleted(index, id)) return 'skipped'
    const saved = byId.get(id)
    const meta = saved ?? drafts.get(id)
    if (!meta) return 'skipped'
    if (!saved && messages.length === 0) return 'skipped'

    const key = bodyKey(id)
    const serialized = serializeMessages(messages)
    // A cold conversation (saved by a late stream event, or demoted by another tab while open here) becomes hot.
    const wasCold = saved?.tier === 'cold'
    if (saved && !wasCold && storage.getItem(key) === serialized) {
      pendingSaves.delete(id)
      return 'skipped'
    }

    const bodyResult = storage.trySetItem(key, serialized)
    if (bodyResult === 'quota') {
      if (onFull === 'relieve' && canDemote() && pickDemotion([id], true)) {
        pendingSaves.set(id, messages)
        startRelief()
        return 'pending'
      }
      if (onFull !== 'silent') setStorageFull(true)
      return 'storage_full'
    }
    if (bodyResult !== 'ok') return 'unavailable'

    const time = now()
    const title = meta.titleSource === 'auto' ? deriveConversationTitle(messages, t, meta.createdAt) : meta.title
    const quiet = onFull === 'silent'

    let indexResult: SaveResult
    if (saved) {
      indexResult = patchEntry(
        id,
        (entry) => {
          const entryTitle = entry.titleSource === 'auto' ? title : entry.title
          if (entry.tier === 'hot' && entryTitle === entry.title && time - entry.updatedAt < INDEX_TOUCH_INTERVAL_MS) return null
          return { ...entry, title: entryTitle, updatedAt: Math.max(entry.updatedAt, time), tier: 'hot' }
        },
        quiet,
      )
      // A body next to a cold entry is taken for a leftover of a move and removed at the next start.
      if (wasCold && indexResult !== 'saved') storage.removeItem(key)
    } else {
      indexResult = writeIndex((current) => ({ ...current, entries: [...current.entries, { ...meta, title, updatedAt: time }] }), quiet)
      if (indexResult === 'saved') drafts.delete(id)
      // Without an index entry the body could never be found or deleted.
      else storage.removeItem(key)
    }
    if (indexResult === 'storage_full' || indexResult === 'unavailable') return indexResult

    pendingSaves.delete(id)
    setStorageFull(false)
    emit({ type: 'messages', id, external: false })
    if (wasCold) scheduleColdRemoval(id)
    scheduleDemotion()
    return 'saved'
  }

  /**
   * Saves the messages of a conversation. The first message saves a draft into the index. Moves `updatedAt`
   * forward and keeps an automatic title up to date with the first user message. Unchanged messages are not
   * written again, so saving what was just loaded does not move the conversation to the top of the list.
   *
   * `relieve: false` reports a full localStorage right away instead of demoting and retrying in the background (the
   * migration, which keeps the old messages when a save fails).
   */
  const saveMessages = (id: string, messages: ClientChatMessage[], { relieve = true }: { relieve?: boolean } = {}): SaveResult =>
    writeMessages(id, messages, relieve ? 'relieve' : 'report')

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

  /** The body of a cold conversation: its OPFS file, or a body an interrupted move left in localStorage. */
  const readCold = async (id: string): Promise<string | null> => (cold ? await cold.read(id) : null) ?? storage.getItem(bodyKey(id))

  /**
   * The messages of a conversation, from whichever tier they are in, without moving it. Rejects with
   * `ConversationStoreError` when a cold conversation cannot be read.
   */
  const loadMessages = async (id: string): Promise<ClientChatMessage[]> => {
    const hot = readHotMessages(id)
    if (hot) return hot
    const raw = await readCold(id).catch(() => null)
    if (raw !== null) return parseStoredMessages(raw)
    // Promoted meanwhile?
    const promoted = readHotMessages(id)
    if (promoted) return promoted
    throw new ConversationStoreError('unavailable')
  }

  /** Moves a cold conversation to localStorage (run under `exclusive`). */
  const promote = async (id: string): Promise<ClientChatMessage[]> => {
    const hot = readHotMessages(id)
    if (hot) return hot
    const raw = await readCold(id)
    if (raw === null) throw new ConversationStoreError('unavailable')
    const messages = parseStoredMessages(raw)
    const key = bodyKey(id)

    for (;;) {
      // Checked right before writing, as the demotions below await: the conversation may have been deleted, or saved hot.
      const entry = readIndex().byId.get(id)
      if (!entry) return messages
      if (entry.tier === 'hot') return readHotMessages(id) ?? messages
      const result = storage.trySetItem(key, raw)
      if (result === 'ok') break
      const victim = result === 'quota' && canDemote() ? pickDemotion([id], true) : null
      // It stays cold and works in memory; its next save tries localStorage again.
      if (!victim || !(await demote(victim.id))) return messages
    }
    if (setTier(id, 'cold', 'hot') !== 'saved') {
      storage.removeItem(key)
      return messages
    }
    // A file left behind is removed by the next `maintainTiers`.
    await cold?.remove(id).catch(() => {})
    return messages
  }

  /**
   * The messages of a conversation that is being opened: a cold one is first moved to localStorage (and another one
   * to the cold tier if more than `HOT_LIMIT` are then hot). Rejects with `ConversationStoreError` when it cannot be
   * read. Mark the conversation open (`markOpen`) first, so it is not demoted again right away.
   */
  const openMessages = async (id: string): Promise<ClientChatMessage[]> => {
    const hot = readHotMessages(id)
    if (hot) return hot
    const messages = await exclusive(() => promote(id))
    scheduleDemotion()
    return messages
  }

  /**
   * Deletes conversations permanently, in one index write. Rejects with `ConversationStoreError` if the index could
   * not be written or the OPFS file of a cold one could not be removed (that one is then not deleted). Hot ones are
   * removed from the index synchronously, before this returns; with cold ones only after their files are gone.
   */
  const deleteMany = async (ids: string[]): Promise<void> => {
    if (!ids.length) return
    const coldIds = ids.filter((id) => readIndex().byId.get(id)?.tier === 'cold')

    const remove = (removeIds: string[]) => {
      const hadDraft = removeIds.map((id) => drafts.delete(id)).some(Boolean)
      const result = removeIds.length ? removeEntries(removeIds) : 'skipped'
      if (result === 'storage_full' || result === 'unavailable') throw new ConversationStoreError(result)
      for (const id of removeIds) storage.removeItem(bodyKey(id))
      if (hadDraft && result === 'skipped') emit({ type: 'index' })
    }

    if (!coldIds.length || !cold) {
      remove(ids)
      return
    }
    const failed = await exclusive(async () => {
      const notRemoved: string[] = []
      for (const id of coldIds) {
        try {
          await cold.remove(id)
        } catch {
          notRemoved.push(id)
        }
      }
      remove(ids.filter((id) => !notRemoved.includes(id)))
      return notRemoved
    })
    if (failed.length) throw new ConversationStoreError('unavailable')
  }

  const deleteConversation = (id: string): Promise<void> => deleteMany([id])

  /**
   * Keeps a conversation hot while it is open (and promoting it in `openMessages` does not demote it right away).
   * Returns the function that releases it; a released conversation may be demoted.
   */
  const markOpen = (id: string) => {
    openIds.set(id, (openIds.get(id) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const count = (openIds.get(id) ?? 1) - 1
      if (count > 0) openIds.set(id, count)
      else openIds.delete(id)
      scheduleDemotion()
    }
  }

  /**
   * Run once when the app starts: repairs what interrupted tier moves left behind (a cold conversation whose
   * localStorage body is still there, OPFS files of conversations that are not cold) and moves conversations beyond
   * `HOT_LIMIT` to the cold tier (also the ones the migration saved). Does nothing without OPFS.
   */
  const maintainTiers = async (): Promise<void> => {
    if (!cold) return
    await exclusive(async () => {
      for (const { id } of list()) {
        if (readIndex().byId.get(id)?.tier !== 'cold' || storage.getItem(bodyKey(id)) === null) continue
        const raw = await cold.read(id).catch(() => undefined)
        if (raw === undefined) continue
        const entry = readIndex().byId.get(id)
        if (entry?.tier !== 'cold' || storage.getItem(bodyKey(id)) === null) continue
        // Without a file the localStorage body is the only copy, so the conversation is hot after all.
        if (raw === null) setTier(id, 'cold', 'hot')
        else storage.removeItem(bodyKey(id))
      }

      const files = await cold.list().catch(() => [] as string[])
      for (const id of files) {
        const entry = readIndex().byId.get(id)
        if (entry?.tier === 'cold') continue
        // A hot entry without a body: the file is the only copy.
        if (entry && storage.getItem(bodyKey(id)) === null) setTier(id, 'hot', 'cold')
        else await cold.remove(id).catch(() => {})
      }

      await demoteExtra()
    }).catch(() => {})
  }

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
    openMessages,
    delete: deleteConversation,
    deleteMany,
    markOpen,
    maintainTiers,
    getActive,
    setActive,
    isStorageFull,
    subscribe,
  }
}

/** The store of the app. Tests make their own with `createConversationStore`. */
export const conversationStore = createConversationStore()
