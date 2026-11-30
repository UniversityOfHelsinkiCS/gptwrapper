import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))
vi.mock('../featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import i18next from 'i18next'
import { createFakeOpfs } from '../../../test/fakeOpfs'
import { type ClientChatMessage, serializeMessages } from '../../components/ChatV2/messages'
import en from '../../locales/en.json'
import safeLocalStorage from '../safeLocalStorage'
import { type ColdStorage, CONVERSATIONS_LOCK, createOpfsColdStorage, webLock } from './coldStorage'
import { bodyKey, type ConversationStorage, ConversationStoreError, createConversationStore, HOT_LIMIT, INDEX_KEY, parseIndex } from './conversationStore'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const START = new Date(2026, 10, 30, 12).getTime()

const user = (content: string): ClientChatMessage => ({ role: 'user', content })

const fileName = (id: string) => `${id}.json`

type Setup = { cold?: ColdStorage | null; storage?: ConversationStorage; lock?: <T>(fn: () => Promise<T>) => Promise<T> }

/** A store on localStorage and an in-memory OPFS, with a controllable clock and ids `c-1`, `c-2`, … */
const makeStore = (setup: Setup = {}) => {
  const opfs = createFakeOpfs()
  const clock = { time: START }
  let next = 0
  const requestPersistence = vi.fn()
  const store = createConversationStore({
    t: i18n.t,
    now: () => clock.time,
    randomId: () => `c-${++next}`,
    eventTarget: new EventTarget(),
    storage: setup.storage,
    cold: setup.cold === undefined ? createOpfsColdStorage(opfs.getRoot) : setup.cold,
    lock: setup.lock,
    requestPersistence,
  })
  const files = opfs.filesOf('conversations')

  /** Saves a new conversation one minute after the previous one. */
  const addConversation = (text: string) => {
    clock.time += 60_000
    const { id } = store.create({ courseId: 'general', model: 'gpt-5-mini' })
    expect(store.saveMessages(id, [user(text)])).toBe('saved')
    return id
  }

  const tierOf = (id: string) => store.get(id)?.tier
  return { store, opfs, files, clock, requestPersistence, addConversation, tierOf }
}

/** Lets the background tier moves finish. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Writes an index entry directly, as an earlier session (or a crash) left it. */
const seedEntry = (id: string, tier: 'hot' | 'cold', updatedAt = START) => {
  const index = parseIndex(localStorage.getItem(INDEX_KEY))
  const entry = { id, courseId: 'general', title: id, titleSource: 'auto', createdAt: updatedAt, updatedAt, model: 'gpt-5-mini', attachedFolders: [], tier }
  localStorage.setItem(INDEX_KEY, JSON.stringify({ ...index, entries: [...index.entries, entry] }))
}

describe('demotion', () => {
  test(`keeps the ${HOT_LIMIT} most recently updated conversations in localStorage and moves the rest to OPFS`, async () => {
    const { store, files, addConversation, tierOf, requestPersistence } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 2 }, (_, i) => addConversation(`Message ${i}`))
    await settle()

    const [oldest, second, ...newest] = ids
    for (const id of [oldest, second]) {
      expect(tierOf(id)).toBe('cold')
      expect(localStorage.getItem(bodyKey(id))).toBeNull()
      expect(files.has(fileName(id))).toBe(true)
      expect(store.readHotMessages(id)).toBeNull()
    }
    expect(files.get(fileName(oldest))).toBe(serializeMessages([user('Message 0')]))
    for (const id of newest) {
      expect(tierOf(id)).toBe('hot')
      expect(files.has(fileName(id))).toBe(false)
    }
    expect(await store.loadMessages(oldest)).toEqual([user('Message 0')])
    // Loading does not move it.
    expect(tierOf(oldest)).toBe('cold')
    expect(requestPersistence).toHaveBeenCalledTimes(1)
  })

  test('writes the OPFS file, then marks the entry cold, then removes the localStorage body', async () => {
    const steps: string[] = []
    const opfs = createFakeOpfs()
    const inner = createOpfsColdStorage(opfs.getRoot)
    const cold: ColdStorage = {
      ...inner,
      write: async (id, raw) => {
        await inner.write(id, raw)
        steps.push(`write ${id}`)
      },
    }
    const storage: ConversationStorage = {
      getItem: (key) => safeLocalStorage.getItem(key),
      trySetItem: (key, value) => {
        if (key === INDEX_KEY) {
          const before = parseIndex(safeLocalStorage.getItem(INDEX_KEY))
            .entries.filter((entry) => entry.tier === 'cold')
            .map((entry) => entry.id)
          for (const entry of parseIndex(value).entries) if (entry.tier === 'cold' && !before.includes(entry.id)) steps.push(`mark ${entry.id}`)
        }
        return safeLocalStorage.trySetItem(key, value)
      },
      removeItem: (key) => {
        steps.push(`remove ${key}`)
        return safeLocalStorage.removeItem(key)
      },
    }
    const { addConversation } = makeStore({ cold, storage })
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()

    expect(steps).toEqual([`write ${ids[0]}`, `mark ${ids[0]}`, `remove ${bodyKey(ids[0])}`])
  })

  test('never demotes an open conversation', async () => {
    const { store, addConversation, tierOf } = makeStore()
    const open = addConversation('Open')
    store.markOpen(open)
    const others = Array.from({ length: HOT_LIMIT }, (_, i) => addConversation(`Other ${i}`))
    await settle()

    expect(tierOf(open)).toBe('hot')
    expect(tierOf(others[0])).toBe('cold')
    expect(others.slice(1).map(tierOf)).toEqual(Array(HOT_LIMIT - 1).fill('hot'))
  })

  test('a conversation opened from OPFS stays hot while open and is demoted first after that', async () => {
    const { store, addConversation, tierOf } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    const [oldest, second] = ids
    // Opened while cold: hot again, and the open one does not count against the limit.
    const release = store.markOpen(oldest)
    await store.openMessages(oldest)
    await settle()
    expect([tierOf(oldest), tierOf(second)]).toEqual(['hot', 'cold'])

    addConversation('Newer')
    await settle()
    expect(tierOf(oldest)).toBe('hot')

    release()
    addConversation('Newest')
    await settle()
    expect(tierOf(oldest)).toBe('cold')
    expect(store.list().filter((entry) => entry.tier === 'hot')).toHaveLength(HOT_LIMIT)
  })

  test('runs under the conversations lock', async () => {
    let calls = 0
    const lock = <T>(fn: () => Promise<T>) => {
      calls++
      return fn()
    }
    const { addConversation } = makeStore({ lock })
    Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    expect(calls).toBeGreaterThan(0)
  })

  test('a failing OPFS write keeps the conversation in localStorage', async () => {
    const { opfs, addConversation, tierOf } = makeStore()
    opfs.failures.write = true
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()

    expect(tierOf(ids[0])).toBe('hot')
    expect(localStorage.getItem(bodyKey(ids[0]))).not.toBeNull()
  })
})

describe('maintainTiers at start', () => {
  test('moves conversations beyond the limit to OPFS (as after the migration)', async () => {
    for (let i = 0; i < HOT_LIMIT + 2; i++) {
      seedEntry(`m-${i}`, 'hot', START + i)
      localStorage.setItem(bodyKey(`m-${i}`), serializeMessages([user(`Migrated ${i}`)]))
    }
    const { store, tierOf } = makeStore()
    await store.maintainTiers()

    expect([tierOf('m-0'), tierOf('m-1'), tierOf('m-2')]).toEqual(['cold', 'cold', 'hot'])
    expect(await store.loadMessages('m-0')).toEqual([user('Migrated 0')])
  })

  test('removes the localStorage body a crash left next to a cold entry', async () => {
    const { store, files, tierOf } = makeStore()
    const body = serializeMessages([user('Crashed')])
    seedEntry('x', 'cold')
    localStorage.setItem(bodyKey('x'), body)
    files.set(fileName('x'), body)

    await store.maintainTiers()
    expect(tierOf('x')).toBe('cold')
    expect(localStorage.getItem(bodyKey('x'))).toBeNull()
    expect(await store.loadMessages('x')).toEqual([user('Crashed')])
  })

  test('keeps the body of a cold entry that has no OPFS file, as a hot conversation', async () => {
    const { store, tierOf } = makeStore()
    seedEntry('x', 'cold')
    localStorage.setItem(bodyKey('x'), serializeMessages([user('Only copy')]))

    await store.maintainTiers()
    expect(tierOf('x')).toBe('hot')
    expect(store.readHotMessages('x')).toEqual([user('Only copy')])
  })

  test('removes OPFS files of hot or deleted conversations, and keeps a file that is the only copy', async () => {
    const { store, files, tierOf } = makeStore()
    seedEntry('hot-with-body', 'hot')
    localStorage.setItem(bodyKey('hot-with-body'), serializeMessages([user('Hot')]))
    files.set(fileName('hot-with-body'), serializeMessages([user('Old')]))
    files.set(fileName('deleted'), serializeMessages([user('Gone')]))
    seedEntry('hot-without-body', 'hot')
    files.set(fileName('hot-without-body'), serializeMessages([user('Only in OPFS')]))

    await store.maintainTiers()
    expect([...files.keys()]).toEqual([fileName('hot-without-body')])
    expect(tierOf('hot-without-body')).toBe('cold')
    expect(store.readHotMessages('hot-with-body')).toEqual([user('Hot')])
  })
})

describe('promotion', () => {
  test('opening a cold conversation moves it to localStorage, removes its file and demotes another one', async () => {
    const { store, files, addConversation, tierOf } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    const [oldest, second] = ids
    expect(tierOf(oldest)).toBe('cold')

    store.markOpen(oldest)
    expect(await store.openMessages(oldest)).toEqual([user('Message 0')])
    expect(tierOf(oldest)).toBe('hot')
    expect(store.readHotMessages(oldest)).toEqual([user('Message 0')])
    expect(files.has(fileName(oldest))).toBe(false)

    await settle()
    expect(tierOf(second)).toBe('cold')
    expect(store.list().filter((entry) => entry.tier === 'hot')).toHaveLength(HOT_LIMIT)
  })

  test('opening a hot conversation reads it right away', async () => {
    const { store, addConversation } = makeStore()
    const id = addConversation('Hot')
    expect(await store.openMessages(id)).toEqual([user('Hot')])
  })

  test('a cold conversation whose file is gone cannot be opened', async () => {
    const { store } = makeStore()
    seedEntry('lost', 'cold')
    await expect(store.openMessages('lost')).rejects.toBeInstanceOf(ConversationStoreError)
    await expect(store.loadMessages('lost')).rejects.toBeInstanceOf(ConversationStoreError)
  })

  test('saving a cold conversation (a late answer) makes it hot and removes its file', async () => {
    const { store, files, addConversation, tierOf } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    const oldest = ids[0]
    store.markOpen(oldest)

    const previous = await store.loadMessages(oldest)
    expect(store.saveMessages(oldest, [...previous, user('Late')])).toBe('saved')
    expect(tierOf(oldest)).toBe('hot')
    await settle()
    expect(files.has(fileName(oldest))).toBe(false)
    expect(store.readHotMessages(oldest)).toEqual([user('Message 0'), user('Late')])
  })
})

/** localStorage that is full for message bodies until a body is removed. */
const fullUntilRemoval = () => {
  const state = { full: false }
  const storage: ConversationStorage = {
    getItem: (key) => safeLocalStorage.getItem(key),
    trySetItem: (key, value) => (state.full && key.startsWith('chat-conversation-') ? 'quota' : safeLocalStorage.trySetItem(key, value)),
    removeItem: (key) => {
      if (key.startsWith('chat-conversation-')) state.full = false
      return safeLocalStorage.removeItem(key)
    },
  }
  return { storage, state }
}

describe('full localStorage', () => {
  test('demotes early and retries the save before reporting a full storage', async () => {
    const { storage, state } = fullUntilRemoval()
    const { store, addConversation, tierOf } = makeStore({ storage })
    const [oldest, open] = [addConversation('Oldest'), addConversation('Open')]
    store.markOpen(open)
    const statuses: boolean[] = []
    store.subscribe((event) => event.type === 'status' && statuses.push(store.isStorageFull()))

    state.full = true
    expect(store.saveMessages(open, [user('Open'), user('More')])).toBe('pending')
    expect(store.saveMessages(open, [user('Open'), user('More'), user('Newest')])).toBe('pending')
    await settle()

    expect(tierOf(oldest)).toBe('cold')
    expect(store.readHotMessages(open)).toEqual([user('Open'), user('More'), user('Newest')])
    expect(store.isStorageFull()).toBe(false)
    expect(statuses).toEqual([])
  })

  test('reports a full storage when nothing can be demoted', async () => {
    const { storage, state } = fullUntilRemoval()
    const { store, addConversation } = makeStore({ storage })
    const only = addConversation('Only')
    store.markOpen(only)
    state.full = true

    expect(store.saveMessages(only, [user('Only'), user('More')])).toBe('storage_full')
    expect(store.isStorageFull()).toBe(true)
  })

  test('reports a full storage when demoting fails', async () => {
    const { storage, state } = fullUntilRemoval()
    const { store, opfs, addConversation } = makeStore({ storage })
    addConversation('Oldest')
    const open = addConversation('Open')
    store.markOpen(open)
    opfs.failures.write = true
    state.full = true

    expect(store.saveMessages(open, [user('Open'), user('More')])).toBe('pending')
    await settle()
    expect(store.isStorageFull()).toBe(true)
  })

  test('relieve: false reports a full storage right away (the migration)', () => {
    const { storage, state } = fullUntilRemoval()
    const { store, addConversation } = makeStore({ storage })
    addConversation('Oldest')
    const { id } = store.create({ courseId: 'general', model: 'gpt-5-mini' })
    state.full = true
    expect(store.saveMessages(id, [user('Migrated')], { relieve: false })).toBe('storage_full')
  })
})

describe('without OPFS', () => {
  test('keeps everything in localStorage', async () => {
    const { store, addConversation, tierOf } = makeStore({ cold: null })
    const ids = Array.from({ length: HOT_LIMIT + 3 }, (_, i) => addConversation(`Message ${i}`))
    await store.maintainTiers()
    await settle()

    expect(ids.map(tierOf)).toEqual(Array(ids.length).fill('hot'))
    expect(store.readHotMessages(ids[0])).toEqual([user('Message 0')])
  })

  test('a full localStorage is reported right away', () => {
    const { storage, state } = fullUntilRemoval()
    const { store, addConversation } = makeStore({ cold: null, storage })
    addConversation('Oldest')
    const open = addConversation('Open')
    state.full = true
    expect(store.saveMessages(open, [user('More')])).toBe('storage_full')
    expect(store.isStorageFull()).toBe(true)
  })
})

describe('delete', () => {
  test('deletes hot and cold conversations', async () => {
    const { store, files, addConversation } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    const [coldId, hotId] = [ids[0], ids[ids.length - 1]]

    const deletingHot = store.delete(hotId)
    // Hot ones leave the list before the promise settles.
    expect(store.get(hotId)).toBeUndefined()
    await deletingHot
    expect(localStorage.getItem(bodyKey(hotId))).toBeNull()

    await store.delete(coldId)
    expect(store.get(coldId)).toBeUndefined()
    expect(files.has(fileName(coldId))).toBe(false)
  })

  test('deleteMany deletes both tiers in one call', async () => {
    const { store, files, addConversation } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()

    await store.deleteMany([ids[0], ids[1]])
    expect(store.list().map((entry) => entry.id)).toEqual(ids.slice(2).reverse())
    expect(files.size).toBe(0)
  })

  test('a cold conversation whose file cannot be removed is kept, and the delete rejects', async () => {
    const { store, opfs, addConversation, tierOf } = makeStore()
    const ids = Array.from({ length: HOT_LIMIT + 1 }, (_, i) => addConversation(`Message ${i}`))
    await settle()
    opfs.failures.remove = true

    await expect(store.delete(ids[0])).rejects.toBeInstanceOf(ConversationStoreError)
    expect(tierOf(ids[0])).toBe('cold')
    expect(await store.loadMessages(ids[0])).toEqual([user('Message 0')])
  })
})

describe('webLock', () => {
  test('runs the function under the conversations lock', async () => {
    const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn())
    vi.stubGlobal('navigator', { ...navigator, locks: { request } })
    expect(await webLock(async () => 'done')).toBe('done')
    expect(request).toHaveBeenCalledWith(CONVERSATIONS_LOCK, expect.any(Function))
  })

  test('runs the function right away without Web Locks', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: undefined })
    expect(await webLock(async () => 'done')).toBe('done')
  })
})
