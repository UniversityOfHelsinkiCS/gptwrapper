import { DEFAULT_MODEL } from '../../../config'
import { parseStoredMessages } from '../../components/ChatV2/messages'
import { parseStoredFolders } from '../../components/MyFiles/AttachFolders'
import { isEmbeddedSearch } from '../../contexts/EmbeddedContext'
import safeLocalStorage from '../safeLocalStorage'
import { type ConversationStorage, type ConversationStore, conversationStore, GENERAL_COURSE_ID } from './conversationStore'

/**
 * Before the conversation history, each course (and the general chat) had one conversation, saved under
 * `general-chat-messages` / `course-<id>-chat-messages`. This moves each of them into the conversation store once
 * (plan: `.scratch/conversation-history/plan.md`, section 11).
 */

export const MIGRATED_KEY = 'chat-conversations-migrated'

const GENERAL_MESSAGES_KEY = 'general-chat-messages'
const COURSE_MESSAGES_KEY = /^course-(.+)-chat-messages$/
const TEMPERATURE_KEY = /^(general|course-.+)-chat-model-temperature$/

export type LegacyMigrationOptions = {
  store?: ConversationStore
  storage?: ConversationStorage & { keys(): string[] }
}

export type LegacyMigrationResult = 'already_migrated' | 'migrated' | 'incomplete'

/** The course of an old messages key, or `null` if the key is not one. */
const courseIdOfKey = (key: string): string | null => {
  if (key === GENERAL_MESSAGES_KEY) return GENERAL_COURSE_ID
  return COURSE_MESSAGES_KEY.exec(key)?.[1] ?? null
}

/** The value of a `useLocalStorageState` key (`{ value }`). */
const readStateValue = (storage: ConversationStorage, key: string): unknown => {
  const raw = storage.getItem(key)
  if (!raw) return undefined
  try {
    return (JSON.parse(raw) as { value?: unknown } | null)?.value
  } catch {
    return undefined
  }
}

const readString = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

const readPrompt = (value: unknown) => {
  const prompt = (value && typeof value === 'object' ? value : {}) as { id?: unknown; name?: unknown }
  const promptId = readString(prompt.id)
  return promptId ? { promptId, promptName: readString(prompt.name) } : {}
}

/**
 * Moves every non-empty old conversation into the store and makes it the active conversation of its course. An old
 * key is removed only after its conversation was saved; one that could not be saved (storage full) stays, and the
 * migration runs again on the next start. Empty old conversations and the old temperature settings are removed.
 * `${prefix}-active-prompt` stays: it is the starting prompt for new conversations.
 *
 * Course names are not known here, so `courseName` is left out; the list shows the live course's name.
 */
export const migrateLegacyConversations = ({ store = conversationStore, storage = safeLocalStorage }: LegacyMigrationOptions = {}): LegacyMigrationResult => {
  if (storage.getItem(MIGRATED_KEY)) return 'already_migrated'

  const keys = storage.keys()
  const model = readString(readStateValue(storage, 'model-v2')) ?? DEFAULT_MODEL
  let complete = true

  for (const key of keys) {
    const courseId = courseIdOfKey(key)
    if (!courseId) continue

    const messages = parseStoredMessages(storage.getItem(key))
    if (messages.length > 0) {
      const prefix = key.slice(0, -'-chat-messages'.length)
      const { id } = store.create({
        courseId,
        model,
        ...readPrompt(readStateValue(storage, `${prefix}-active-prompt`)),
        attachedFolders: parseStoredFolders(readStateValue(storage, `${prefix}-attached-folders`)),
      })
      // No demotion here (it is async): a save that does not fit keeps the old messages for the next start, after
      // `maintainTiers` has moved conversations to OPFS.
      if (store.saveMessages(id, messages, { relieve: false }) !== 'saved') {
        complete = false
        continue
      }
      store.setActive(courseId, id)
    }
    storage.removeItem(key)
  }

  for (const key of keys) {
    if (TEMPERATURE_KEY.test(key)) storage.removeItem(key)
  }

  if (!complete) return 'incomplete'
  storage.trySetItem(MIGRATED_KEY, '1')
  return 'migrated'
}

/** Runs the migration when the full app starts, never in embedded mode (`?embedded=true`). */
export const migrateLegacyConversationsOnAppStart = (search: string, options?: LegacyMigrationOptions): LegacyMigrationResult | 'embedded' => {
  if (isEmbeddedSearch(new URLSearchParams(search))) return 'embedded'
  return migrateLegacyConversations(options)
}
