import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))
vi.mock('../featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import i18next from 'i18next'
import type { UserMessage } from '../../../shared/chat'
import { type ClientChatMessage, MESSAGES_VERSION, serializeMessages } from '../../components/ChatV2/messages'
import en from '../../locales/en.json'
import safeLocalStorage from '../safeLocalStorage'
import {
  activeConversationKey,
  bodyKey,
  type ConversationStorage,
  type ConversationStoreEvent,
  ConversationStoreError,
  createConversationStore,
  INDEX_KEY,
  INDEX_TOUCH_INTERVAL_MS,
  parseIndex,
  TOMBSTONE_TTL_MS,
} from './conversationStore'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})

const START = new Date(2026, 10, 30, 12).getTime()

/** A store with a controllable clock and predictable ids. */
const makeStore = (options: { storage?: ConversationStorage; eventTarget?: EventTarget; prefix?: string } = {}) => {
  const clock = { time: START }
  let next = 0
  const store = createConversationStore({
    t: i18n.t,
    now: () => clock.time,
    randomId: () => `${options.prefix ?? 'id'}-${++next}`,
    storage: options.storage,
    eventTarget: options.eventTarget ?? new EventTarget(),
  })
  return { store, clock }
}

const user = (content: string, extra: Partial<UserMessage> = {}): UserMessage => ({ role: 'user', content, ...extra })
const assistant = (text: string): ClientChatMessage => ({ role: 'assistant', parts: [{ type: 'text', text }] })

const input = { courseId: 'general', model: 'gpt-5-mini' }

const storedIndex = () => JSON.parse(localStorage.getItem(INDEX_KEY) ?? 'null')

/** localStorage-backed storage that reports a full storage while `full` is set. */
const fillableStorage = () => {
  const state = { full: false }
  const storage: ConversationStorage = {
    getItem: (key) => safeLocalStorage.getItem(key),
    trySetItem: (key, value) => (state.full ? 'quota' : safeLocalStorage.trySetItem(key, value)),
    removeItem: (key) => safeLocalStorage.removeItem(key),
  }
  return { storage, state }
}

describe('create and saveMessages', () => {
  test('a new conversation is a draft until its first message', () => {
    const { store } = makeStore()
    const meta = store.create({ ...input, courseName: undefined, promptId: 'p1', promptName: 'Tutor', attachedFolders: ['Notes'] })

    expect(meta).toMatchObject({ id: 'id-1', courseId: 'general', title: '', titleSource: 'auto', model: 'gpt-5-mini', tier: 'hot' })
    expect(meta.promptId).toBe('p1')
    expect(meta.attachedFolders).toEqual(['Notes'])
    expect(store.get(meta.id)).toEqual(meta)
    expect(store.list()).toEqual([])
    expect(localStorage.getItem(INDEX_KEY)).toBeNull()
  })

  test('saving no messages for a draft writes nothing', () => {
    const { store } = makeStore()
    const { id } = store.create(input)

    expect(store.saveMessages(id, [])).toBe('skipped')
    expect(localStorage.getItem(INDEX_KEY)).toBeNull()
    expect(localStorage.getItem(bodyKey(id))).toBeNull()
    expect(store.list()).toEqual([])
  })

  test('the first message saves the conversation with an automatic title', () => {
    const { store, clock } = makeStore()
    const { id } = store.create({ ...input, courseId: 'hy-opt-cur-1', courseName: 'Ohjelmointi' })
    clock.time += 1000

    expect(store.saveMessages(id, [user('How do I reverse a list in Python?')])).toBe('saved')

    const [entry] = store.list()
    expect(entry).toMatchObject({
      id,
      courseId: 'hy-opt-cur-1',
      courseName: 'Ohjelmointi',
      title: 'How do I reverse a list in Python?',
      createdAt: START,
      updatedAt: START + 1000,
    })
    expect(JSON.parse(localStorage.getItem(bodyKey(id))!)).toEqual({ value: [user('How do I reverse a list in Python?')], messagesVersion: MESSAGES_VERSION })
    expect(storedIndex()).toMatchObject({ version: 1, entries: [{ id }], tombstones: [] })
  })

  test('saved messages read back', async () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    const messages = [user('Hello'), assistant('Hi!')]
    store.saveMessages(id, messages)

    expect(store.readHotMessages(id)).toEqual(messages)
    expect(await store.loadMessages(id)).toEqual(messages)
  })

  test('reading an unknown conversation gives no messages', async () => {
    const { store } = makeStore()
    expect(store.readHotMessages('nope')).toEqual([])
    expect(await store.loadMessages('nope')).toEqual([])
  })

  test('saving an unknown id does nothing', () => {
    const { store } = makeStore()
    expect(store.saveMessages('nope', [user('Hello')])).toBe('skipped')
    expect(localStorage.getItem(bodyKey('nope'))).toBeNull()
  })

  test('saving moves updatedAt forward at most every few seconds while the title stays', () => {
    const { store, clock } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])

    clock.time += 1000
    store.saveMessages(id, [user('Hello'), assistant('Hi')])
    expect(store.get(id)?.updatedAt).toBe(START)
    expect(store.readHotMessages(id)).toHaveLength(2)

    clock.time += INDEX_TOUCH_INTERVAL_MS
    store.saveMessages(id, [user('Hello'), assistant('Hi there')])
    expect(store.get(id)?.updatedAt).toBe(clock.time)
  })

  test('unchanged messages are not written again', () => {
    const { store, clock } = makeStore()
    const { id } = store.create(input)
    const messages = [user('Hello')]
    store.saveMessages(id, messages)

    clock.time += INDEX_TOUCH_INTERVAL_MS * 2
    expect(store.saveMessages(id, [...messages])).toBe('skipped')
    expect(store.get(id)?.updatedAt).toBe(START)
  })

  test('the list is sorted by updatedAt, newest first, and keeps its identity until the index changes', () => {
    const { store, clock } = makeStore()
    const a = store.create(input)
    store.saveMessages(a.id, [user('A')])
    clock.time += 10_000
    const b = store.create(input)
    store.saveMessages(b.id, [user('B')])

    const list = store.list()
    expect(list.map((entry) => entry.title)).toEqual(['B', 'A'])
    expect(store.list()).toBe(list)

    clock.time += 10_000
    store.saveMessages(a.id, [user('A'), assistant('reply')])
    expect(store.list()).not.toBe(list)
    expect(store.list().map((entry) => entry.title)).toEqual(['A', 'B'])
  })

  test('the automatic title follows the first user message', () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('', { attachments: 'slides.pdf' })])
    expect(store.get(id)?.title).toBe('slides.pdf')

    store.saveMessages(id, [user('Summarize these slides', { attachments: 'slides.pdf' })])
    expect(store.get(id)?.title).toBe('Summarize these slides')
  })

  test('the fallback title has the creation date', () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('')])
    expect(store.get(id)?.title).toBe('New conversation 11/30/2026')
  })
})

describe('updateMeta', () => {
  test('renaming makes a user title that saving does not change', () => {
    const { store, clock } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])

    clock.time += 1000
    expect(store.updateMeta(id, { title: 'My study notes' })).toBe('saved')
    expect(store.get(id)).toMatchObject({ title: 'My study notes', titleSource: 'user', updatedAt: START })

    clock.time += INDEX_TOUCH_INTERVAL_MS
    store.saveMessages(id, [user('Something else entirely')])
    expect(store.get(id)?.title).toBe('My study notes')
  })

  test('changes model, prompt and folders without reordering', () => {
    const { store, clock } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])
    clock.time += 60_000

    store.updateMeta(id, { model: 'gpt-6-luna', promptId: 'p2', promptName: 'Quiz master', attachedFolders: ['A', 'B'] })
    expect(store.get(id)).toMatchObject({
      model: 'gpt-6-luna',
      promptId: 'p2',
      promptName: 'Quiz master',
      attachedFolders: ['A', 'B'],
      updatedAt: START,
      titleSource: 'auto',
    })

    store.updateMeta(id, { promptId: undefined, promptName: undefined })
    expect(store.get(id)?.promptId).toBeUndefined()
    expect(storedIndex().entries[0]).not.toHaveProperty('promptId')
  })

  test('changes a draft in memory only, and the draft is saved with the change', () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    store.updateMeta(id, { model: 'gpt-6-luna', title: 'Named early' })

    expect(store.get(id)).toMatchObject({ model: 'gpt-6-luna', title: 'Named early', titleSource: 'user' })
    expect(localStorage.getItem(INDEX_KEY)).toBeNull()

    store.saveMessages(id, [user('Hello')])
    expect(store.list()[0]).toMatchObject({ id, model: 'gpt-6-luna', title: 'Named early' })
  })

  test('an unknown id is skipped', () => {
    const { store } = makeStore()
    expect(store.updateMeta('nope', { title: 'x' })).toBe('skipped')
  })
})

describe('delete', () => {
  test('removes the entry and the messages and leaves a tombstone', async () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])

    await store.delete(id)

    expect(store.list()).toEqual([])
    expect(store.get(id)).toBeUndefined()
    expect(localStorage.getItem(bodyKey(id))).toBeNull()
    expect(storedIndex().tombstones).toEqual([{ id, deletedAt: START }])
  })

  test('deleteMany deletes several in one write', async () => {
    const { store } = makeStore()
    const ids = ['a', 'b', 'c'].map((text) => {
      const { id } = store.create(input)
      store.saveMessages(id, [user(text)])
      return id
    })
    const setItem = vi.spyOn(safeLocalStorage, 'trySetItem')

    await store.deleteMany([ids[0], ids[2]])

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(store.list().map((entry) => entry.id)).toEqual([ids[1]])
    expect(localStorage.getItem(bodyKey(ids[0]))).toBeNull()
    expect(localStorage.getItem(bodyKey(ids[1]))).not.toBeNull()
    setItem.mockRestore()
  })

  test('deleting a draft forgets it', async () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    await store.delete(id)
    expect(store.get(id)).toBeUndefined()
    expect(store.saveMessages(id, [user('Hello')])).toBe('skipped')
  })

  test('tombstones older than 30 days are pruned on the next write', async () => {
    const { store, clock } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])
    await store.delete(id)

    clock.time += TOMBSTONE_TTL_MS + 1
    const other = store.create(input)
    store.saveMessages(other.id, [user('Later')])

    expect(storedIndex().tombstones).toEqual([])
  })

  test('rejects when the index cannot be written, and keeps the messages', async () => {
    const { storage, state } = fillableStorage()
    const { store } = makeStore({ storage })
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])

    state.full = true
    await expect(store.delete(id)).rejects.toBeInstanceOf(ConversationStoreError)
    expect(store.get(id)).toBeDefined()
    expect(localStorage.getItem(bodyKey(id))).not.toBeNull()
  })
})

describe('several tabs', () => {
  test('two writers keep both of their conversations', () => {
    const tabA = makeStore({ prefix: 'a' }).store
    const tabB = makeStore({ prefix: 'b' }).store
    // Both tabs have read the (empty) index before either writes.
    expect(tabA.list()).toEqual([])
    expect(tabB.list()).toEqual([])

    const a = tabA.create(input)
    const b = tabB.create(input)
    tabA.saveMessages(a.id, [user('From tab A')])
    tabB.saveMessages(b.id, [user('From tab B')])

    expect(new Set(tabA.list().map((entry) => entry.title))).toEqual(new Set(['From tab A', 'From tab B']))
    expect(storedIndex().entries).toHaveLength(2)
  })

  test('a rename in one tab and new messages in another both survive', () => {
    const { store: tabA, clock } = makeStore({ prefix: 'a' })
    const tabB = makeStore({ prefix: 'b' }).store
    const { id } = tabA.create(input)
    tabA.saveMessages(id, [user('Hello')])

    tabB.updateMeta(id, { title: 'Renamed in B' })
    clock.time += INDEX_TOUCH_INTERVAL_MS
    tabA.saveMessages(id, [user('Hello'), assistant('Hi')])

    expect(tabA.get(id)).toMatchObject({ title: 'Renamed in B', titleSource: 'user', updatedAt: clock.time })
    expect(tabB.get(id)).toMatchObject({ title: 'Renamed in B', updatedAt: clock.time })
  })

  test('the newest updatedAt wins when two tabs save the same conversation', () => {
    const { store: tabA, clock: clockA } = makeStore({ prefix: 'a' })
    const { store: tabB, clock: clockB } = makeStore({ prefix: 'b' })
    const { id } = tabA.create(input)
    tabA.saveMessages(id, [user('Hello')])

    clockA.time += 2 * INDEX_TOUCH_INTERVAL_MS
    tabA.saveMessages(id, [user('Hello'), assistant('A')])
    // Tab B's clock is behind.
    clockB.time += INDEX_TOUCH_INTERVAL_MS
    tabB.saveMessages(id, [user('Hello'), assistant('B')])

    expect(tabA.get(id)?.updatedAt).toBe(clockA.time)
  })

  test('a tombstone keeps a conversation deleted in another tab from coming back', async () => {
    const { store: tabA, clock } = makeStore({ prefix: 'a' })
    const tabB = makeStore({ prefix: 'b' }).store
    const { id } = tabA.create(input)
    tabA.saveMessages(id, [user('Hello')])

    await tabB.delete(id)
    clock.time += INDEX_TOUCH_INTERVAL_MS
    expect(tabA.saveMessages(id, [user('Hello'), assistant('Still streaming')])).toBe('skipped')
    expect(tabA.updateMeta(id, { title: 'x' })).toBe('skipped')

    expect(tabA.list()).toEqual([])
    expect(localStorage.getItem(bodyKey(id))).toBeNull()
  })

  test('an index written with a stale copy of a deleted entry does not bring it back', async () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])
    const stale = localStorage.getItem(INDEX_KEY)!
    await store.delete(id)

    // An older tab writes the entry back together with the tombstone it merged in.
    const index = parseIndex(stale)
    localStorage.setItem(INDEX_KEY, JSON.stringify({ ...index, tombstones: storedIndex().tombstones }))
    const other = store.create(input)
    store.saveMessages(other.id, [user('Other')])

    expect(store.list().map((entry) => entry.id)).toEqual([other.id])
  })

  test('storage events from other tabs reach subscribers', () => {
    const target = new EventTarget()
    const { store } = makeStore({ eventTarget: target })
    const events: ConversationStoreEvent[] = []
    const unsubscribe = store.subscribe((event) => events.push(event))

    target.dispatchEvent(new StorageEvent('storage', { key: INDEX_KEY }))
    target.dispatchEvent(new StorageEvent('storage', { key: bodyKey('abc') }))
    target.dispatchEvent(new StorageEvent('storage', { key: 'model-v2' }))
    target.dispatchEvent(new StorageEvent('storage', { key: null }))

    expect(events).toEqual([{ type: 'index' }, { type: 'messages', id: 'abc', external: true }, { type: 'index' }])

    unsubscribe()
    target.dispatchEvent(new StorageEvent('storage', { key: INDEX_KEY }))
    expect(events).toHaveLength(3)
  })

  test("another tab's index write shows in the list without an event", () => {
    const tabA = makeStore({ prefix: 'a' }).store
    const tabB = makeStore({ prefix: 'b' }).store
    const before = tabA.list()
    const { id } = tabB.create(input)
    tabB.saveMessages(id, [user('Hello')])
    expect(tabA.list()).not.toBe(before)
    expect(tabA.list().map((entry) => entry.id)).toEqual([id])
  })
})

describe('events from this tab', () => {
  test('saving and changing emit index and message events', async () => {
    const { store } = makeStore()
    const events: ConversationStoreEvent[] = []
    store.subscribe((event) => events.push(event))

    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])
    store.updateMeta(id, { title: 'x' })
    await store.delete(id)

    expect(events).toEqual([{ type: 'index' }, { type: 'index' }, { type: 'messages', id, external: false }, { type: 'index' }, { type: 'index' }])
  })
})

describe('full storage', () => {
  test('a full storage is reported as state, not thrown, and clears on the next successful save', () => {
    const { storage, state } = fillableStorage()
    const { store } = makeStore({ storage })
    const events: ConversationStoreEvent[] = []
    store.subscribe((event) => events.push(event))
    const { id } = store.create(input)
    store.saveMessages(id, [user('Hello')])

    state.full = true
    let result: unknown
    expect(() => (result = store.saveMessages(id, [user('Hello'), assistant('Hi')]))).not.toThrow()
    expect(result).toBe('storage_full')
    expect(store.isStorageFull()).toBe(true)
    expect(store.readHotMessages(id)).toEqual([user('Hello')])

    state.full = false
    expect(store.saveMessages(id, [user('Hello'), assistant('Hi')])).toBe('saved')
    expect(store.isStorageFull()).toBe(false)
    expect(events.filter((event) => event.type === 'status')).toHaveLength(2)
  })

  test('a draft whose first save does not fit stays a draft', () => {
    const { storage, state } = fillableStorage()
    const { store } = makeStore({ storage })
    const { id } = store.create(input)

    state.full = true
    expect(store.saveMessages(id, [user('Hello')])).toBe('storage_full')
    expect(store.list()).toEqual([])
    expect(store.get(id)).toBeDefined()

    state.full = false
    expect(store.saveMessages(id, [user('Hello')])).toBe('saved')
    expect(store.list()).toHaveLength(1)
  })

  test('a body without an index entry is removed when the index does not fit', () => {
    const { storage } = fillableStorage()
    const indexFull: ConversationStorage = { ...storage, trySetItem: (key, value) => (key === INDEX_KEY ? 'quota' : storage.trySetItem(key, value)) }
    const { store } = makeStore({ storage: indexFull })
    const { id } = store.create(input)

    expect(store.saveMessages(id, [user('Hello')])).toBe('storage_full')
    expect(localStorage.getItem(bodyKey(id))).toBeNull()
    expect(store.isStorageFull()).toBe(true)
  })

  test('a real QuotaExceededError from localStorage is caught', () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    const realStorage = globalThis.localStorage
    const throwing = {
      getItem: (key: string) => realStorage.getItem(key),
      removeItem: (key: string) => realStorage.removeItem(key),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    }
    Object.defineProperty(globalThis, 'localStorage', { value: throwing, configurable: true, writable: true })
    try {
      expect(store.saveMessages(id, [user('Hello')])).toBe('storage_full')
      expect(store.isStorageFull()).toBe(true)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: realStorage, configurable: true, writable: true })
    }
  })
})

describe('active conversation per course', () => {
  test('is remembered per course and only while the conversation exists', async () => {
    const { store } = makeStore()
    const general = store.create(input)
    store.saveMessages(general.id, [user('Hello')])
    const course = store.create({ ...input, courseId: 'otm-123' })
    store.saveMessages(course.id, [user('Course')])

    store.setActive('general', general.id)
    store.setActive('otm-123', course.id)
    expect(store.getActive('general')).toBe(general.id)
    expect(store.getActive('otm-123')).toBe(course.id)
    expect(localStorage.getItem(activeConversationKey('general'))).toBe(JSON.stringify({ value: general.id }))
    expect(activeConversationKey('general')).toBe('general-active-conversation')
    expect(activeConversationKey('otm-123')).toBe('course-otm-123-active-conversation')

    await store.delete(course.id)
    expect(store.getActive('otm-123')).toBeNull()

    store.setActive('general', null)
    expect(store.getActive('general')).toBeNull()
    expect(localStorage.getItem(activeConversationKey('general'))).toBeNull()
  })

  test('a broken value is ignored', () => {
    const { store } = makeStore()
    localStorage.setItem(activeConversationKey('general'), 'not json')
    expect(store.getActive('general')).toBeNull()
  })
})

describe('parseIndex', () => {
  test('a missing or broken index is empty', () => {
    expect(parseIndex(null)).toEqual({ version: 1, entries: [], tombstones: [] })
    expect(parseIndex('{oops')).toEqual({ version: 1, entries: [], tombstones: [] })
  })

  test('drops broken entries and fills in missing fields', () => {
    const index = parseIndex(
      JSON.stringify({
        version: 1,
        entries: [
          { id: 'ok', courseId: 'general', createdAt: 1, updatedAt: 2, attachedFolders: ['A', 3] },
          { id: 'no-course', createdAt: 1, updatedAt: 2 },
          null,
        ],
        tombstones: [{ id: 'x', deletedAt: 5 }, { id: 'y' }],
      }),
    )
    expect(index.entries).toEqual([
      {
        id: 'ok',
        courseId: 'general',
        courseName: undefined,
        title: '',
        titleSource: 'auto',
        createdAt: 1,
        updatedAt: 2,
        model: '',
        promptId: undefined,
        promptName: undefined,
        attachedFolders: ['A'],
        tier: 'hot',
      },
    ])
    expect(index.tombstones).toEqual([{ id: 'x', deletedAt: 5 }])
  })
})

describe('body format', () => {
  test('is the format useChatMessages uses', () => {
    const { store } = makeStore()
    const { id } = store.create(input)
    const messages = [user('Hello'), assistant('Hi')]
    store.saveMessages(id, messages)
    expect(localStorage.getItem(bodyKey(id))).toBe(serializeMessages(messages))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})
