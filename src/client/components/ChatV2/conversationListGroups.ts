import type { ConversationMeta } from '../../util/conversations/conversationStore'

/** The date groups of the conversation list, newest first. */
export const CONVERSATION_GROUPS = ['today', 'yesterday', 'previous7Days', 'previous30Days', 'older'] as const
export type ConversationGroupKey = (typeof CONVERSATION_GROUPS)[number]

/** Each group shows this many rows at first, and this many more on every "Show more". */
export const CONVERSATION_GROUP_PAGE_SIZE = 50

export type ConversationGroup = { key: ConversationGroupKey; conversations: ConversationMeta[] }

/** Local midnight `days` days before the day of `now`. */
const startOfDay = (now: number, days = 0) => {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - days)
  return date.getTime()
}

/** Which group a conversation updated at `updatedAt` belongs to. Days are calendar days in the local time zone. */
export const conversationGroupOf = (updatedAt: number, now: number): ConversationGroupKey => {
  if (updatedAt >= startOfDay(now)) return 'today'
  if (updatedAt >= startOfDay(now, 1)) return 'yesterday'
  if (updatedAt >= startOfDay(now, 7)) return 'previous7Days'
  if (updatedAt >= startOfDay(now, 30)) return 'previous30Days'
  return 'older'
}

/**
 * The conversations in date groups by `updatedAt`, in the order they come in (the store lists the most recently
 * updated first). Empty groups are left out.
 */
export const groupConversations = (conversations: ConversationMeta[], now: number): ConversationGroup[] => {
  const groups = new Map<ConversationGroupKey, ConversationMeta[]>()
  for (const conversation of conversations) {
    const key = conversationGroupOf(conversation.updatedAt, now)
    const group = groups.get(key)
    if (group) group.push(conversation)
    else groups.set(key, [conversation])
  }
  return CONVERSATION_GROUPS.flatMap((key) => {
    const group = groups.get(key)
    return group ? [{ key, conversations: group }] : []
  })
}

/** The conversations whose title, course label or course id contain the query, ignoring case. */
export const filterConversations = (conversations: ConversationMeta[], query: string, courseLabel: (conversation: ConversationMeta) => string) => {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return conversations
  return conversations.filter((conversation) =>
    [conversation.title, courseLabel(conversation), conversation.courseId].some((text) => text.toLocaleLowerCase().includes(needle)),
  )
}
