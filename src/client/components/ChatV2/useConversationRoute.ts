import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useConversation, useConversationMessages } from '../../hooks/useConversations'
import { type CreateConversationInput, conversationStore, GENERAL_COURSE_ID } from '../../util/conversations/conversationStore'
import { enqueueSnackbar } from '../common/Snackbar'

export const CONVERSATION_PARAM = 'conversation'
export const NEW_CONVERSATION_PARAM = 'new'

/** What a new conversation starts with, besides its course. */
export type NewConversationInput = Omit<CreateConversationInput, 'courseId'>

type Target = { courseId: string; conversation: string | null; isNew: boolean }

type Resolved = {
  /** The URL the conversation was resolved for, see `targetKey`. */
  key: string
  id: string
  /** `?conversation=` named a conversation that is not in this browser; `id` is a new one. */
  notFound: boolean
}

const targetKey = ({ courseId, conversation, isNew }: Target) => JSON.stringify([courseId, conversation, isNew])

/** A conversation of this course that is not saved yet. (One that could not be saved, storage full, may have messages.) */
const isDraftOf = (id: string, courseId: string) =>
  conversationStore.get(id)?.courseId === courseId && !conversationStore.list().some((entry) => entry.id === id)

type Current = { id: string; empty: boolean } | null

/**
 * Which conversation the URL opens, given the one open now (`current`, null on the first render):
 * - `?conversation=<id>`: that one; one that is not in this browser opens a new conversation (`notFound`), and the URL
 *   is then replaced with `?new`
 * - `?new`: a new conversation, unless the open one already is a new, empty one
 * - neither: the open one if it is of this course (opening and closing the prompt dialog drops the query), otherwise
 *   the conversation last open in the course, or a new one
 */
const resolve = (target: Target, current: Current, newConversation: () => NewConversationInput): Resolved => {
  const currentId = current?.id ?? null
  const key = targetKey(target)
  const keep = (id: string): Resolved => ({ key, id, notFound: false })
  const create = (notFound = false): Resolved => ({ key, id: conversationStore.create({ ...newConversation(), courseId: target.courseId }).id, notFound })

  if (target.conversation) {
    if (target.conversation === currentId || conversationStore.get(target.conversation)) return keep(target.conversation)
    return create(true)
  }
  if (target.isNew) return current?.empty && isDraftOf(current.id, target.courseId) ? keep(current.id) : create()
  if (currentId && conversationStore.get(currentId)?.courseId === target.courseId) return keep(currentId)
  const active = conversationStore.getActive(target.courseId)
  return active ? keep(active) : create()
}

/** The query with `?conversation=<id>` or `?new` (written without a value) in place of either, other params kept. */
export const conversationSearch = (params: URLSearchParams, open: { conversation: string } | { isNew: true }) => {
  const rest = new URLSearchParams(params)
  rest.delete(CONVERSATION_PARAM)
  rest.delete(NEW_CONVERSATION_PARAM)
  const own = 'conversation' in open ? `${CONVERSATION_PARAM}=${encodeURIComponent(open.conversation)}` : NEW_CONVERSATION_PARAM
  const others = rest.toString()
  return `?${own}${others ? `&${others}` : ''}`
}

type Options = {
  /** False in embedded mode, which keeps its one conversation per course in `useChatMessages`: nothing is resolved or saved. */
  enabled: boolean
  /** The course of the chat, `general` for the general chat. */
  courseId: string
  /** The course's name, stored on its conversations as a label for when the course is gone. */
  courseName?: string
  /** What a new conversation starts with. Called while rendering, when the URL asks for a new conversation. */
  newConversation: () => NewConversationInput
  /** See `useConversationMessages`. Off while streaming. */
  followExternalChanges: boolean
  /**
   * False while the course cannot be chatted in (still loading, closed, no access): the open conversation is then not
   * remembered nor put in the URL, so a bare course URL keeps the course's own redirect or closed view. Default true.
   */
  remember?: boolean
}

/**
 * The conversation the full app shows, picked by the URL (see `resolve`), and its messages from the conversation store.
 *
 * - A new conversation is a draft until its first message. Once a conversation has messages it becomes the course's
 *   remembered conversation (bare `/<courseId>` reopens it) and the URL gets `?conversation=<id>` (replace).
 * - `startNewConversation` navigates to `?new`. Switching conversations is a URL change; the caller resets its per-chat
 *   state when `conversationId` changes.
 * - `setMessages` is bound to the conversation it was made for (see `useConversationMessages`): a stream keeps writing
 *   to the conversation it was started in after the user has opened another one.
 */
export const useConversationRoute = ({ enabled, courseId, courseName, newConversation, followExternalChanges, remember = true }: Options) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const target: Target = { courseId, conversation: searchParams.get(CONVERSATION_PARAM), isNew: searchParams.has(NEW_CONVERSATION_PARAM) }
  const key = enabled ? targetKey(target) : null

  // Resolved while rendering, so the conversation and the URL never disagree in a committed render.
  const [resolved, setResolved] = useState<Resolved | null>(() => (enabled ? resolve(target, null, newConversation) : null))
  const isEmpty = useRef(true)
  let current = resolved
  if ((current?.key ?? null) !== key) {
    current = enabled ? resolve(target, resolved && { id: resolved.id, empty: isEmpty.current }, newConversation) : null
    setResolved(current)
  }
  const conversationId = current?.id ?? null

  const [messages, setMessages, status] = useConversationMessages(conversationId, { followExternalChanges })
  isEmpty.current = messages.length === 0

  // A conversation that is not in this browser: say so, and put the new conversation opened instead in the URL as
  // `?new` (replace). Not while the course cannot be chatted in, which keeps its own redirect or closed view.
  const announced = useRef<string | null>(null)
  useEffect(() => {
    if (!current?.notFound) return
    if (announced.current !== current.key) {
      announced.current = current.key
      enqueueSnackbar(t('conversations:notFound'), { variant: 'info' })
    }
    if (remember) navigate({ search: conversationSearch(searchParams, { isNew: true }) }, { replace: true })
  }, [current, remember])

  // A conversation of another course opens in its own course. (Runs again if another navigation in the same commit
  // wins, as the URL then changes again.)
  useEffect(() => {
    const meta = conversationId ? conversationStore.get(conversationId) : undefined
    if (meta && meta.courseId !== courseId) {
      navigate({ pathname: `/${meta.courseId}`, search: conversationSearch(new URLSearchParams(), { conversation: meta.id }) }, { replace: true })
    }
  }, [conversationId, courseId, searchParams, navigate])

  // A conversation with messages is remembered and in the URL.
  const hasMessages = messages.length > 0
  useEffect(() => {
    if (!remember || !conversationId || !hasMessages) return
    const meta = conversationStore.get(conversationId)
    if (!meta || meta.courseId !== courseId) return
    conversationStore.setActive(courseId, conversationId)
    if (searchParams.get(CONVERSATION_PARAM) !== conversationId) {
      navigate({ search: conversationSearch(searchParams, { conversation: conversationId }) }, { replace: true })
    }
  }, [remember, conversationId, hasMessages, courseId, searchParams, navigate])

  // The course name may load after the conversation was made; conversations made before the history (migrated) have none.
  useEffect(() => {
    if (!conversationId || !courseName) return
    const meta = conversationStore.get(conversationId)
    if (meta && meta.courseId === courseId && !meta.courseName) conversationStore.updateMeta(conversationId, { courseName })
  }, [conversationId, courseId, courseName])

  /** `replace` replaces the open conversation in the history (it was deleted, so Back should not return to it). */
  const startNewConversation = useCallback(
    ({ replace = false }: { replace?: boolean } = {}) => {
      const alreadyNew = searchParams.has(NEW_CONVERSATION_PARAM) && !searchParams.has(CONVERSATION_PARAM)
      navigate({ search: conversationSearch(searchParams, { isNew: true }) }, { replace: replace || alreadyNew })
    },
    [navigate, searchParams],
  )

  /**
   * The open conversation is gone (deleted, or it could not be read): a new conversation takes its place in the history,
   * so Back does not return to it. New conversations are made in the general chat, also from a course.
   */
  const leaveConversation = useCallback(() => {
    if (courseId === GENERAL_COURSE_ID) startNewConversation({ replace: true })
    else navigate({ pathname: `/${GENERAL_COURSE_ID}`, search: conversationSearch(new URLSearchParams(), { isNew: true }) }, { replace: true })
  }, [courseId, navigate, startNewConversation])

  // The open conversation was deleted elsewhere (bulk delete in the settings, another tab): open a new conversation in
  // its place. Back should not return to it.
  const openMeta = useConversation(conversationId ?? undefined)
  const seen = useRef<string | null>(null)
  useEffect(() => {
    if (!conversationId) return
    if (openMeta) {
      seen.current = conversationId
      return
    }
    if (seen.current !== conversationId) return
    seen.current = null
    leaveConversation()
  }, [conversationId, openMeta, leaveConversation])

  // A conversation in OPFS that could not be read: say so and open a new conversation in its place (Back tries again).
  const failedId = status === 'failed' ? conversationId : null
  useEffect(() => {
    if (!failedId) return
    enqueueSnackbar(t('conversations:openFailed'), { variant: 'error' })
    leaveConversation()
  }, [failedId])

  return {
    /** Null in embedded mode. */
    conversationId,
    messages,
    setMessages,
    /** The open conversation's messages are being read from OPFS; there is nothing to show or send to yet. */
    loading: status === 'loading',
    /** The open conversation's messages have been read (false also while a conversation that could not be read is left). */
    ready: status === 'ready',
    startNewConversation,
    leaveConversation,
  }
}
