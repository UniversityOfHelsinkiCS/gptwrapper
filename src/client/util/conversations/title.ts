import type { TFunction } from 'i18next'
import { readMessageContent, type UserMessage } from '../../../shared/chat'
import type { QuickAction } from '../../../shared/quote'
import type { ClientChatMessage } from '../../components/ChatV2/messages'

/** Automatic titles are cut to about this many characters. */
export const TITLE_MAX_LENGTH = 60

/** A cut is moved back to the last space only if that keeps at least this much of the title, so one long word is not cut to almost nothing. */
const MIN_WORD_BOUNDARY = TITLE_MAX_LENGTH / 2

const quickActionLabel = (action: QuickAction, t: TFunction): string => {
  switch (action) {
    case 'explain':
      return t('fileViewer:explain')
    case 'summarize':
      return t('fileViewer:summarize')
    case 'translate':
      return t('fileViewer:translate')
  }
}

/** Collapses whitespace and cuts the text to `TITLE_MAX_LENGTH` characters at a word boundary, ending with "…". */
export const shortenTitle = (text: string): string => {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= TITLE_MAX_LENGTH) return collapsed
  const cut = collapsed.slice(0, TITLE_MAX_LENGTH)
  const space = cut.lastIndexOf(' ')
  const shortened = space >= MIN_WORD_BOUNDARY ? cut.slice(0, space) : cut
  return `${shortened.trimEnd()}…`
}

/**
 * The automatic title of a conversation from its first user message. What the chat shows for the message is used:
 * a quick action's name (its `content` is the request for the model), the visible text of a quiz answer, or the
 * typed text. Quotes are left out. A message with only an attachment gets the file name, and anything else
 * "New conversation" with the date the conversation was created.
 */
export const deriveTitle = (message: UserMessage | undefined, t: TFunction, createdAt: number): string => {
  if (message?.quickAction) return quickActionLabel(message.quickAction, t)
  const text = message ? shortenTitle(readMessageContent(message)) : ''
  if (text) return text
  const attachment = message?.attachments ? shortenTitle(message.attachments) : ''
  if (attachment) return attachment
  return t('conversations:untitled', { date: new Date(createdAt), interpolation: { escapeValue: false } })
}

/** `deriveTitle` for a whole conversation: its first user message decides. */
export const deriveConversationTitle = (messages: ClientChatMessage[], t: TFunction, createdAt: number): string =>
  deriveTitle(
    messages.find((msg): msg is UserMessage => msg.role === 'user'),
    t,
    createdAt,
  )
