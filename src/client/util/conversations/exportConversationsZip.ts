import type { TFunction } from 'i18next'
import { type ClientChatMessage, MESSAGES_VERSION } from '../../components/ChatV2/messages'
import { type ConversationMeta, type ConversationStore, conversationStore, GENERAL_COURSE_ID } from './conversationStore'

/**
 * "Download all conversations (.zip)": every conversation of this browser, from both tiers, as an archive.
 *
 * - `general/` and `<course name> (<courseId>)/` folders with one `YYYY-MM-DD <title>.md` per conversation, the same
 *   Markdown as a single conversation's download. The date is the day the conversation was started.
 * - `conversations.json`: the index entries as stored and the messages in the stored `{ value, messagesVersion }`
 *   format (what `parseStoredMessages` reads), a complete backup. There is no import yet.
 *
 * A conversation whose messages cannot be read is left out of the Markdown files, kept in `conversations.json` with
 * `messages: null`, and returned in `failed`, so one broken file does not stop the whole export.
 *
 * The zip library (fflate) and the Markdown formatter are loaded only when a zip is made.
 */

export const CONVERSATIONS_JSON = 'conversations.json'
export const GENERAL_FOLDER = 'general'

export type ExportedConversation = {
  entry: ConversationMeta
  messages: { value: ClientChatMessage[]; messagesVersion: number } | null
}

export type ConversationsExport = {
  format: 'currechat-conversations'
  version: 1
  exportedAt: string
  conversations: ExportedConversation[]
}

export type ConversationsZip = { blob: Blob; fileName: string; failed: ConversationMeta[] }

type ExportOptions = {
  t: TFunction
  store?: Pick<ConversationStore, 'list' | 'loadMessages'>
  /** The live name of a course (from the user's courses), when known. Falls back to the stored `courseName`. */
  courseName?: (courseId: string) => string | undefined
  now?: () => Date
}

/** Longest file or folder name part kept, in characters, before the date, the suffix and the extension. */
const NAME_MAX = 80

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/i

/**
 * A file or folder name that Windows, macOS and Linux all accept: no `<>:"/\|?*` or control characters, no leading
 * or trailing dots or spaces, not a reserved Windows device name, at most `max` characters. `fallback` (cleaned the
 * same way) when nothing is left.
 */
export const sanitizeFileName = (name: string, fallback: string, max = NAME_MAX): string => {
  const clean = cleanName(name, max) || cleanName(fallback, max) || '_'
  return WINDOWS_RESERVED.test(clean) ? `_${clean}` : clean
}

const cleanName = (name: string, max: number) => {
  const replaced = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return [...replaced]
    .slice(0, max)
    .join('')
    .replace(/^[.\s]+|[.\s]+$/g, '')
}

const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM-DD` in local time. */
export const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/**
 * Names that are unique in a case-insensitive file system (Windows, macOS): the second `x.md` becomes `x (2).md`.
 */
export const createNameDeduplicator = () => {
  const used = new Set<string>()
  return (base: string, extension = '') => {
    let name = `${base}${extension}`
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${extension}`
    used.add(name.toLowerCase())
    return name
  }
}

export const zipFileName = (date: Date) => `currechat-conversations-${localDate(date)}.zip`

export const exportConversationsZip = async ({
  t,
  store = conversationStore,
  courseName,
  now = () => new Date(),
}: ExportOptions): Promise<ConversationsZip> => {
  const [{ zipSync, strToU8 }, { formatMessagesAsText }] = await Promise.all([import('fflate'), import('../../components/ChatV2/api')])
  const exportedAt = now()

  // Oldest first, so the plain name goes to the oldest of the conversations with the same title and day.
  const entries = [...store.list()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

  const folders = new Map<string, string>()
  const folderNames = createNameDeduplicator()
  const folderOf = (entry: ConversationMeta) => {
    const existing = folders.get(entry.courseId)
    if (existing) return existing
    let base: string
    if (entry.courseId === GENERAL_COURSE_ID) base = GENERAL_FOLDER
    else {
      const name = courseName?.(entry.courseId) || entry.courseName
      const id = sanitizeFileName(entry.courseId, '_')
      base = name ? `${sanitizeFileName(name, '_')} (${id})` : id
    }
    const folder = folderNames(base)
    folders.set(entry.courseId, folder)
    return folder
  }
  const fileNames = new Map<string, ReturnType<typeof createNameDeduplicator>>()

  const files: Record<string, Uint8Array> = {}
  const conversations: ExportedConversation[] = []
  const failed: ConversationMeta[] = []

  for (const entry of entries) {
    let messages: ClientChatMessage[]
    try {
      messages = await store.loadMessages(entry.id)
    } catch {
      failed.push(entry)
      conversations.push({ entry, messages: null })
      continue
    }
    conversations.push({ entry, messages: { value: messages, messagesVersion: MESSAGES_VERSION } })

    const folder = folderOf(entry)
    if (!fileNames.has(folder)) fileNames.set(folder, createNameDeduplicator())
    const title = sanitizeFileName(entry.title, t('conversations:untitled', { date: new Date(entry.createdAt) }))
    const name = fileNames.get(folder)!(`${localDate(new Date(entry.createdAt))} ${title}`, '.md')
    files[`${folder}/${name}`] = strToU8(formatMessagesAsText(messages, t))
  }

  const backup: ConversationsExport = { format: 'currechat-conversations', version: 1, exportedAt: exportedAt.toISOString(), conversations }
  files[CONVERSATIONS_JSON] = strToU8(JSON.stringify(backup, null, 2))

  return { blob: new Blob([zipSync(files, { level: 6 }) as BlobPart], { type: 'application/zip' }), fileName: zipFileName(exportedAt), failed }
}
