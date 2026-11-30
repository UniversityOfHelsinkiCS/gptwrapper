import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ClientChatMessage } from '../components/ChatV2/messages'
import { type ConversationMeta, type ConversationStore, conversationStore } from '../util/conversations/conversationStore'

/** Thin React wrappers around `conversationStore`. The store does the work; see its module comment. */

const subscribeTo = (store: ConversationStore, type: 'index' | 'status') => (onChange: () => void) =>
  store.subscribe((event) => {
    if (event.type === type) onChange()
  })

const subscribeIndex = subscribeTo(conversationStore, 'index')
const subscribeStatus = subscribeTo(conversationStore, 'status')

/** All saved conversations, most recently updated first. Updates live, also for changes made in other tabs. */
export const useConversations = (): ConversationMeta[] => useSyncExternalStore(subscribeIndex, conversationStore.list)

/** One conversation's meta (also a draft's), or undefined if there is no such conversation. */
export const useConversation = (id: string | undefined): ConversationMeta | undefined =>
  useSyncExternalStore(subscribeIndex, () => (id ? conversationStore.get(id) : undefined))

/** True while the store could not save because the storage is full. */
export const useConversationStorageFull = (): boolean => useSyncExternalStore(subscribeStatus, conversationStore.isStorageFull)

type MessagesState = {
  id: string | null
  messages: ClientChatMessage[]
  /** The messages as they were read from the store; they are not written back. */
  loaded: ClientChatMessage[]
}

const NO_MESSAGES: ClientChatMessage[] = []

const loadState = (id: string | null): MessagesState => {
  const messages = (id && conversationStore.readHotMessages(id)) || NO_MESSAGES
  return { id, messages, loaded: messages }
}

type Options = {
  /** Reload the messages when another tab changes them. Turn off while streaming, so the run keeps its own messages. */
  followExternalChanges?: boolean
}

/**
 * The messages of a conversation, saved to the store when they change. The full app's replacement for
 * `useChatMessages` (which embedded mode keeps using). Changing `id` loads the other conversation.
 *
 * `setMessages` belongs to the conversation that was open when it was made: called after the user has switched to
 * another conversation (a late stream event), it updates the original conversation in the store and leaves the open
 * one alone.
 *
 * Without an `id` (embedded mode, which does not use the store) there are no messages and nothing is saved.
 */
export const useConversationMessages = (
  id: string | null,
  { followExternalChanges = true }: Options = {},
): [ClientChatMessage[], Dispatch<SetStateAction<ClientChatMessage[]>>] => {
  const [state, setState] = useState(() => loadState(id))
  let current = state
  if (state.id !== id) {
    current = loadState(id)
    setState(current)
  }

  // Which conversation is shown, for setters made for an earlier one. Set while rendering so that it is right
  // from the moment the new id is rendered.
  const openId = useRef(id)
  openId.current = id
  const follow = useRef(followExternalChanges)
  follow.current = followExternalChanges

  useEffect(() => {
    if (state.id && state.messages !== state.loaded) conversationStore.saveMessages(state.id, state.messages)
  }, [state])

  useEffect(() => {
    if (!id) return
    return conversationStore.subscribe((event) => {
      if (event.type === 'messages' && event.external && event.id === id && follow.current) setState(loadState(id))
    })
  }, [id])

  const setMessages = useCallback<Dispatch<SetStateAction<ClientChatMessage[]>>>(
    (action) => {
      if (id && openId.current !== id) {
        const save = (previous: ClientChatMessage[]) => conversationStore.saveMessages(id, typeof action === 'function' ? action(previous) : action)
        const hot = conversationStore.readHotMessages(id)
        if (hot) save(hot)
        else void conversationStore.loadMessages(id).then(save)
        return
      }
      setState((prev) => {
        if (prev.id !== id) return prev
        const messages = typeof action === 'function' ? action(prev.messages) : action
        return messages === prev.messages ? prev : { ...prev, messages }
      })
    },
    [id],
  )

  return [current.messages, setMessages]
}
