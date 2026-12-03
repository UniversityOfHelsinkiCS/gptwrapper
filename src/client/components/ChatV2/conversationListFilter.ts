import type { ConversationMeta } from '../../util/conversations/conversationStore'

/** The list shows this many rows at first, and this many more on every "Show more". */
export const CONVERSATION_PAGE_SIZE = 10

/** The conversations whose title, course label or course id contain the query, ignoring case. */
export const filterConversations = (conversations: ConversationMeta[], query: string, courseLabel: (conversation: ConversationMeta) => string) => {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return conversations
  return conversations.filter((conversation) =>
    [conversation.title, courseLabel(conversation), conversation.courseId].some((text) => text.toLocaleLowerCase().includes(needle)),
  )
}
