import { type Dispatch, type SetStateAction, useEffect, useState } from 'react'
import safeLocalStorage from '../../util/safeLocalStorage'
import { type ClientChatMessage, parseStoredMessages, serializeMessages } from './messages'

/**
 * The conversation saved in localStorage. Old saved conversations are migrated once on load
 * and written back with `messagesVersion: 2`. The stored shape stays `{ value }` like useLocalStorageState.
 *
 * Embedded mode keeps its one conversation per course here; the full app uses the conversation store
 * (`useConversationMessages`) and passes no `key`, so nothing is read or written.
 */
export const useChatMessages = (key: string | null): [ClientChatMessage[], Dispatch<SetStateAction<ClientChatMessage[]>>] => {
  const [messages, setMessages] = useState(() => (key ? parseStoredMessages(safeLocalStorage.getItem(key)) : []))

  useEffect(() => {
    if (key) safeLocalStorage.setItem(key, serializeMessages(messages))
  }, [key, messages])

  return [messages, setMessages]
}
