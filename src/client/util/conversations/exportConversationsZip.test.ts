import { beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))
vi.mock('../featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../apiClient', () => ({ default: {}, postAbortableStream: vi.fn() }))
vi.mock('../../hooks/apiHooks', () => ({ useGetQuery: vi.fn() }))
vi.mock('../email', () => ({ sendEmail: vi.fn() }))
vi.mock('../saveFile', () => ({ saveFileWithDialog: vi.fn() }))

import { strFromU8, unzipSync } from 'fflate'
import i18next from 'i18next'
import { formatMessagesAsText } from '../../components/ChatV2/api'
import { type ClientChatMessage, parseStoredMessages, serializeMessages } from '../../components/ChatV2/messages'
import en from '../../locales/en.json'
import type { ColdStorage } from './coldStorage'
import { bodyKey, type ConversationMeta, createConversationStore, INDEX_KEY } from './conversationStore'
import { type ConversationsExport, createNameDeduplicator, exportConversationsZip, sanitizeFileName } from './exportConversationsZip'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})

const day = (d: number, hour = 12) => new Date(2026, 10, d, hour).getTime()

const entry = (id: string, patch: Partial<ConversationMeta> = {}): ConversationMeta => ({
  id,
  courseId: 'general',
  title: `Title ${id}`,
  titleSource: 'auto',
  createdAt: day(1),
  updatedAt: day(1),
  model: 'gpt-5-mini',
  attachedFolders: [],
  tier: 'hot',
  ...patch,
})

const conversationOf = (text: string): ClientChatMessage[] => [
  { role: 'user', content: `Question ${text}` },
  { role: 'assistant', parts: [{ type: 'text', text: `Answer ${text}` }] } as ClientChatMessage,
]

/** Seeds the index; hot bodies go to localStorage, cold ones to `coldFiles`. */
const setup = (entries: ConversationMeta[], { failingCold = [] as string[] } = {}) => {
  localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries, tombstones: [] }))
  const coldFiles = new Map<string, string>()
  for (const e of entries) {
    const raw = serializeMessages(conversationOf(e.id))
    if (e.tier === 'hot') localStorage.setItem(bodyKey(e.id), raw)
    else coldFiles.set(e.id, raw)
  }
  const cold: ColdStorage = {
    read: async (id) => {
      if (failingCold.includes(id)) throw new Error('broken file')
      return coldFiles.get(id) ?? null
    },
    write: async (id, raw) => void coldFiles.set(id, raw),
    remove: async (id) => void coldFiles.delete(id),
    list: async () => [...coldFiles.keys()],
  }
  return createConversationStore({ t: i18n.t, eventTarget: new EventTarget(), cold, lock: (fn) => fn(), requestPersistence: () => {} })
}

const unzip = async (blob: Blob) => {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  return Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]))
}

const NOW = new Date(2026, 10, 30, 9)

describe('exportConversationsZip', () => {
  test('puts each conversation in its course folder as the Markdown of a single download, plus conversations.json', async () => {
    const store = setup([
      entry('g1', { title: 'Photosynthesis', createdAt: day(3) }),
      entry('c1', { courseId: 'hy-opt-cur-1', courseName: 'Old name', title: 'Week 1', createdAt: day(5), tier: 'cold' }),
      entry('c2', { courseId: 'otm-2', courseName: 'Stored name', title: 'Essay', createdAt: day(6) }),
      entry('c3', { courseId: 'otm-3', title: 'No name', createdAt: day(7) }),
    ])

    const { blob, fileName, failed } = await exportConversationsZip({
      t: i18n.t,
      store,
      courseName: (courseId) => (courseId === 'hy-opt-cur-1' ? 'Biology: Cells' : undefined),
      now: () => NOW,
    })
    const files = await unzip(blob)

    expect(fileName).toBe('currechat-conversations-2026-11-30.zip')
    expect(failed).toEqual([])
    expect(Object.keys(files).sort()).toEqual([
      'Biology_ Cells (hy-opt-cur-1)/2026-11-05 Week 1.md',
      'Stored name (otm-2)/2026-11-06 Essay.md',
      'conversations.json',
      'general/2026-11-03 Photosynthesis.md',
      'otm-3/2026-11-07 No name.md',
    ])
    // Read from the cold tier without moving it
    expect(store.get('c1')?.tier).toBe('cold')
    expect(files['Biology_ Cells (hy-opt-cur-1)/2026-11-05 Week 1.md']).toBe(formatMessagesAsText(conversationOf('c1'), i18n.t))
    expect(files['general/2026-11-03 Photosynthesis.md']).toContain('Answer g1')
  })

  test('conversations.json has the index entries and messages that parseStoredMessages reads back', async () => {
    const entries = [entry('a', { createdAt: day(2) }), entry('b', { createdAt: day(3), tier: 'cold', promptId: 'p', promptName: 'Prompt' })]
    const store = setup(entries)

    const { blob } = await exportConversationsZip({ t: i18n.t, store, now: () => NOW })
    const backup = JSON.parse((await unzip(blob))['conversations.json']) as ConversationsExport

    expect(backup).toMatchObject({ format: 'currechat-conversations', version: 1, exportedAt: NOW.toISOString() })
    expect(backup.conversations.map((c) => c.entry)).toEqual(entries)
    for (const { entry: e, messages } of backup.conversations) {
      expect(parseStoredMessages(JSON.stringify(messages))).toEqual(conversationOf(e.id))
    }
  })

  test('sanitizes and deduplicates file names', async () => {
    const store = setup([
      entry('a', { title: 'What is a/b? <x> "y" | z*', createdAt: day(4, 9) }),
      entry('b', { title: 'Same', createdAt: day(4, 10) }),
      entry('c', { title: 'same', createdAt: day(4, 11) }),
      entry('d', { title: 'Same', createdAt: day(4, 12) }),
      entry('e', { title: '  ...  ', createdAt: day(4, 13) }),
      entry('f', { courseId: 'otm-1', courseName: 'CON', title: 'Trailing dots...', createdAt: day(4, 14) }),
    ])

    const files = await unzip((await exportConversationsZip({ t: i18n.t, store, now: () => NOW })).blob)

    expect(Object.keys(files).sort()).toEqual([
      '_CON (otm-1)/2026-11-04 Trailing dots.md',
      'conversations.json',
      'general/2026-11-04 New conversation 11_4_2026.md',
      'general/2026-11-04 Same (3).md',
      'general/2026-11-04 Same.md',
      'general/2026-11-04 What is a_b_ _x_ _y_ _ z_.md',
      'general/2026-11-04 same (2).md',
    ])
  })

  test('a conversation that cannot be read is reported and the others are still exported', async () => {
    const store = setup([entry('ok', { title: 'Readable', createdAt: day(2) }), entry('bad', { title: 'Broken', createdAt: day(3), tier: 'cold' })], {
      failingCold: ['bad'],
    })

    const { blob, failed } = await exportConversationsZip({ t: i18n.t, store, now: () => NOW })
    const files = await unzip(blob)

    expect(failed.map((e) => e.id)).toEqual(['bad'])
    expect(Object.keys(files).sort()).toEqual(['conversations.json', 'general/2026-11-02 Readable.md'])
    const backup = JSON.parse(files['conversations.json']) as ConversationsExport
    expect(backup.conversations.map((c) => [c.entry.id, c.messages === null])).toEqual([
      ['ok', false],
      ['bad', true],
    ])
  })
})

describe('file names', () => {
  test('sanitizeFileName', () => {
    expect(sanitizeFileName('a:b\\c\u0001d', 'x')).toBe('a_b_c_d')
    expect(sanitizeFileName(' . ', 'fallback')).toBe('fallback')
    expect(sanitizeFileName('nul', 'x')).toBe('_nul')
    expect(sanitizeFileName('x'.repeat(200), 'x')).toHaveLength(80)
  })

  test('createNameDeduplicator ignores case', () => {
    const name = createNameDeduplicator()
    expect([name('A', '.md'), name('a', '.md'), name('A', '.md'), name('A', '.txt')]).toEqual(['A.md', 'a (2).md', 'A (3).md', 'A.txt'])
  })
})
