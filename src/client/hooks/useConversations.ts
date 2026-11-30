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

/**
 * - `ready`: the messages are there
 * - `loading`: the conversation is in the cold tier (OPFS) and is being moved to localStorage
 * - `failed`: the cold conversation could not be read; nothing is saved for it
 */
export type ConversationMessagesStatus = 'ready' | 'loading' | 'failed'

type MessagesState = {
  id: string | null
  messages: ClientChatMessage[]
  status: ConversationMessagesStatus
}

const NO_MESSAGES: ClientChatMessage[] = []

const loadState = (id: string | null): MessagesState => {
  const hot = id ? conversationStore.readHotMessages(id) : NO_MESSAGES
  if (hot === null) return { id, messages: NO_MESSAGES, status: 'loading' }
  return { id, messages: hot.length ? hot : NO_MESSAGES, status: 'ready' }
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
 * A conversation in the cold tier is `loading` (no messages, setting them does nothing) until it has been moved to
 * localStorage, then `ready`; `failed` if it could not be read. The open conversation is kept hot (`markOpen`).
 *
 * Without an `id` (embedded mode, which does not use the store) there are no messages and nothing is saved.
 */
export const useConversationMessages = (
  id: string | null,
  { followExternalChanges = true }: Options = {},
): [ClientChatMessage[], Dispatch<SetStateAction<ClientChatMessage[]>>, ConversationMessagesStatus] => {
  const [state, setState] = useState(() => loadState(id))
  let current = state
  if (state.id !== id) {
    current = loadState(id)
    setState(current)
  }

  // What the setters of the open conversation build on: the state as last set, also when it has not been rendered yet.
  // The setters save right away instead of after rendering, because an update rendered together with a switch to
  // another conversation (an answer that finishes as the user navigates) is never committed, so it would be lost.
  const latest = useRef(current)
  const rendered = useRef(current)
  if (rendered.current !== current) {
    rendered.current = current
    latest.current = current
  }

  // Which conversation is shown, for setters made for an earlier one. Set while rendering so that it is right
  // from the moment the new id is rendered.
  const openId = useRef(id)
  openId.current = id
  const follow = useRef(followExternalChanges)
  follow.current = followExternalChanges

  // Before the effect below, so a cold conversation is open by the time it is moved to localStorage.
  useEffect(() => {
    if (!id) return
    return conversationStore.markOpen(id)
  }, [id])

  useEffect(() => {
    if (!state.id || state.status !== 'loading') return
    const loadingId = state.id
    const settle = (next: (prev: MessagesState) => MessagesState) =>
      setState((prev) => (prev.id === loadingId && prev.status === 'loading' ? next(prev) : prev))
    conversationStore.openMessages(loadingId).then(
      (messages) => settle(() => ({ id: loadingId, messages, status: 'ready' })),
      () => settle((prev) => ({ ...prev, status: 'failed' })),
    )
  }, [state])

  useEffect(() => {
    if (!id) return
    return conversationStore.subscribe((event) => {
      if (event.type !== 'messages' || !event.external || event.id !== id || !follow.current) return
      const next = loadState(id)
      // Another tab moved it to the cold tier: what is shown stays, and its next save makes it hot again.
      if (next.status === 'ready') setState(next)
    })
  }, [id])

  const setMessages = useCallback<Dispatch<SetStateAction<ClientChatMessage[]>>>(
    (action) => {
      if (id && openId.current !== id) {
        const save = (previous: ClientChatMessage[]) => conversationStore.saveMessages(id, typeof action === 'function' ? action(previous) : action)
        const hot = conversationStore.readHotMessages(id)
        if (hot) save(hot)
        // A cold conversation that cannot be read loses this late update; it never replaces the stored messages.
        else void conversationStore.loadMessages(id).then(save, () => {})
        return
      }
      const prev = latest.current
      if (!id || prev.id !== id || prev.status !== 'ready') return
      const messages = typeof action === 'function' ? action(prev.messages) : action
      if (messages === prev.messages) return
      latest.current = { ...prev, messages }
      conversationStore.saveMessages(id, messages)
      setState(latest.current)
    },
    [id],
  )

  return [current.messages, setMessages, current.status]
}
