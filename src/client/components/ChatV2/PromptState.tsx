import React, { createContext, useContext, ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useLocalStorageState from '../../hooks/useLocalStorageState'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Prompt } from '../../types'
import apiClient, { type ApiError } from '../../util/apiClient'
import { type UseMutateAsyncFunction, useMutation, useQuery } from '@tanstack/react-query'
import useCourse from '../../hooks/useCourse'
import useUniversityPrompts from '../../hooks/useUniversityPrompts'
import { useAnalyticsDispatch } from '../../stores/analytics'
import type { PromptCreationParams, PromptEditableParams } from '@shared/prompt'
import type { MessageGenerationInfo } from '@shared/chat'
import { invalidateAllPromptLists } from '../../util/promptQueries'
import { useIsEmbedded } from '../../contexts/EmbeddedContext'
import { useConversation } from '../../hooks/useConversations'
import { conversationStore, GENERAL_COURSE_ID } from '../../util/conversations/conversationStore'
import { enqueueSnackbar } from '../common/Snackbar'
import safeLocalStorage from '../../util/safeLocalStorage'
import { requestFocusAfterNavigate } from '../../util/accessibility'
import { conversationSearch } from './useConversationRoute'

export type CreatePromptMutation = UseMutateAsyncFunction<Prompt, ApiError, Omit<PromptCreationParams, 'userId'>, unknown>
export type DeletePromptMutation = UseMutateAsyncFunction<void, ApiError, string, unknown>
export type EditPromptMutation = UseMutateAsyncFunction<Prompt, ApiError, PromptEditableParams & { id: string }, unknown>
export type SetPromptPublishedMutation = UseMutateAsyncFunction<Prompt, ApiError, { id: string; published: boolean }, unknown>

interface PromptSelectorStateType {
  /** The prompt of the open conversation (full app), or of the course's one conversation (embedded mode). */
  activePrompt: Prompt | undefined
  /** The prompt picked last in this course (`${prefix}-active-prompt`): what a new conversation starts with. */
  defaultPrompt: Prompt | undefined
  /**
   * The full app tells which conversation is open, and whether it has messages (or is being read, so it has); its prompt
   * is then `activePrompt`. Null: no conversation (embedded).
   */
  bindConversation: (conversationId: string | null, hasMessages?: boolean) => void
  /**
   * The open conversation has a prompt that is not known yet (the prompt lists are loading): `activePrompt` is undefined
   * until then, and nothing may be sent, it would go without the prompt.
   */
  isPromptLoading: boolean
  /** The stored name of the prompt that is loading, to show meanwhile. */
  loadingPromptName: string | undefined
  /**
   * The user picks a prompt (undefined: none) in a prompt picker, for the chat of `courseId` (default: this chat), and is
   * taken to that chat. See `selectPrompt` below.
   */
  selectPrompt: (prompt: Prompt | undefined, options?: { courseId?: string }) => void
  /** Sets the one listener called when the user picks a prompt (not for `?promptId=` links), e.g. to close the narrow-screen drawer. */
  setOnPromptPicked: (listener: (() => void) | null) => void
  /** Changes the open conversation's prompt in place (and the default), for edits of that prompt (e.g. its source materials). */
  handleChangePrompt: (newPrompt: Prompt | undefined) => void
  coursePrompts: Prompt[]
  myPrompts: Prompt[]
  urlPrompt: Prompt | undefined
  isUrlPromptUnavailable: boolean
  isPromptHidden: boolean
  isPromptEditable: boolean
  promptInfo: MessageGenerationInfo['promptInfo']
  createPromptMutation: CreatePromptMutation
  deletePromptMutation: DeletePromptMutation
  editPromptMutation: EditPromptMutation
  setPromptPublishedMutation: SetPromptPublishedMutation
}

const PromptStateContext = createContext<PromptSelectorStateType | undefined>(undefined)

/** The stored default prompt of a chat, as `useLocalStorageState` stores it (`{ value }`). */
const promptStorageKey = (courseId: string) => `course-${courseId}-active-prompt`
const readStoredPrompt = (key: string): Prompt | undefined => {
  try {
    return (JSON.parse(safeLocalStorage.getItem(key) ?? 'null') as { value?: Prompt } | null)?.value
  } catch {
    return undefined
  }
}
const writeStoredPrompt = (key: string, prompt: Prompt | undefined) => {
  if (prompt) safeLocalStorage.setItem(key, JSON.stringify({ value: prompt }))
  else safeLocalStorage.removeItem(key)
}

export const PromptStateProvider: React.FC<{
  children: ReactNode
}> = ({ children }) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlPromptId = searchParams.get('promptId')
  const { courseId } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const { data: course, refetch: refetchCourse, isFetching: isCourseFetching } = useCourse(courseId)

  const {
    data: myPrompts,
    refetch,
    isFetching: isMyPromptsFetching,
  } = useQuery<Prompt[]>({
    queryKey: ['/prompts/my-prompts'],
    initialData: [],
  })

  const refetchPrompts = () => {
    refetch()
    invalidateAllPromptLists()
    if (courseId !== 'general') {
      refetchCourse()
    }
  }

  // Used to validate a selected university prompt: it lives in neither course.prompts
  // nor myPrompts, so without this list an admin's deletion would not clear it.
  const { groups: universityPromptGroups, isPending: universityPromptsPending, isError: universityPromptsFailed } = useUniversityPrompts()
  const universityPrompts = universityPromptGroups.flatMap((group) => group.prompts)

  const localStoragePrefix = courseId ? `course-${courseId}` : 'general'
  const { t } = useTranslation()
  const isEmbedded = useIsEmbedded()

  // The last pick in the course. In embedded mode it is the prompt of the chat; in the full app the default of new
  // conversations, and the open conversation has its own (`promptId` on the conversation).
  const storedPromptKey = `${localStoragePrefix}-active-prompt`
  const [storedPrompt, setStoredPrompt] = useLocalStorageState<Prompt | undefined>(storedPromptKey, undefined)
  // The provider stays when the route goes to another course, and `useLocalStorageState` reads its key only once: read
  // the other course's own default (otherwise this course's would be carried over to it).
  const [readPromptKey, setReadPromptKey] = useState(storedPromptKey)
  if (readPromptKey !== storedPromptKey) {
    setReadPromptKey(storedPromptKey)
    setStoredPrompt(readStoredPrompt(storedPromptKey))
  }
  const [boundConversation, setBoundConversation] = useState<{ id: string | null; hasMessages: boolean }>({ id: null, hasMessages: false })
  const conversationId = boundConversation.id
  const bindConversation = (id: string | null, hasMessages = false) =>
    setBoundConversation((previous) => (previous.id === id && previous.hasMessages === hasMessages ? previous : { id, hasMessages }))
  const conversation = useConversation(conversationId ?? undefined)

  const findListedPrompt = (id: string) =>
    universityPrompts.find((p) => p.id === id) || course?.prompts?.find((p) => p.id === id) || myPrompts?.find((p) => p.id === id)

  // The conversation's prompt, from the prompt lists (the stored prompt stands in until they have loaded).
  const conversationPromptId = conversation?.promptId
  const activePrompt: Prompt | undefined = conversation
    ? conversationPromptId
      ? findListedPrompt(conversationPromptId) ?? (storedPrompt?.id === conversationPromptId ? storedPrompt : undefined)
      : undefined
    : storedPrompt

  /** Sets the prompt of the open conversation, and the course's default for new conversations. */
  const setActivePrompt = (prompt: Prompt | undefined) => {
    setStoredPrompt(prompt)
    if (conversationId) conversationStore.updateMeta(conversationId, { promptId: prompt?.id, promptName: prompt?.name })
  }

  const urlPrompt = course?.prompts.find((p) => p.id === urlPromptId)
  const isUrlPromptUnavailable = !!urlPromptId && !!course && !urlPrompt
  const isPromptHidden = activePrompt?.hidden ?? false
  const isPromptEditable = activePrompt === undefined || activePrompt?.type === 'PERSONAL'
  const dispatchAnalytics = useAnalyticsDispatch()

  const handleChangePrompt = (newPrompt: Prompt | undefined) => {
    if (!newPrompt) {
      setActivePrompt(undefined)
      return
    }

    setActivePrompt(newPrompt)

    // If new prompt is not the url prompt, remove promptId from url
    if (newPrompt.id !== urlPromptId) {
      searchParams.delete('promptId')
      setSearchParams(searchParams)
    }
  }

  const thisCourseId = courseId ?? GENERAL_COURSE_ID
  const onPromptPicked = useRef<(() => void) | null>(null)
  // Stable, so that the listener's effect runs only when its own dependencies change.
  const setOnPromptPicked = useRef((listener: (() => void) | null) => {
    onPromptPicked.current = listener
  }).current

  /**
   * A pick in the full app does not change a conversation that has messages: it opens a new conversation (`?new`) with
   * the prompt, and the prompt becomes the default of new conversations. A new, empty conversation of this chat takes the
   * prompt. A pick for the chat of another course always opens a new conversation there.
   * Embedded mode has its one conversation, which takes the prompt.
   * `stay`: the prompt dialog stays open (a prompt saved in the editor), the conversation behind it changes.
   * `link`: a `?promptId=` link, the URL is replaced.
   */
  const pickPrompt = (
    prompt: Prompt | undefined,
    { courseId: targetCourseId = thisCourseId, mode = 'leave' }: { courseId?: string; mode?: 'leave' | 'stay' | 'link' } = {},
  ) => {
    const targetPath = `/${targetCourseId}`
    if (mode !== 'link') onPromptPicked.current?.()
    if (isEmbedded) {
      handleChangePrompt(prompt)
      if (mode === 'leave') navigate(targetPath)
      return
    }
    if (targetCourseId !== thisCourseId) {
      // Read when the route gets there (see `readPromptKey`), before the new conversation is made with it.
      writeStoredPrompt(promptStorageKey(targetCourseId), prompt)
      requestFocusAfterNavigate('chat-input')
      navigate({ pathname: targetPath, search: conversationSearch(new URLSearchParams(), { isNew: true }) })
      return
    }
    if (!boundConversation.hasMessages) {
      handleChangePrompt(prompt)
      if (mode === 'leave') navigate(targetPath)
      return
    }
    // The new conversation is made (while rendering the `?new` URL) with the default prompt.
    setStoredPrompt(prompt)
    if (mode === 'link') {
      const rest = new URLSearchParams(searchParams)
      rest.delete('promptId')
      navigate({ search: conversationSearch(rest, { isNew: true }) }, { replace: true })
      return
    }
    if (mode === 'stay') {
      navigate({ search: conversationSearch(searchParams, { isNew: true }) })
      return
    }
    // From the prompt dialog the chat input gets the focus once the dialog has closed, otherwise right away.
    if (pathname === targetPath) document.getElementById('chat-input')?.focus()
    else requestFocusAfterNavigate('chat-input')
    navigate({ pathname: targetPath, search: conversationSearch(new URLSearchParams(), { isNew: true }) })
  }

  const selectPrompt = (prompt: Prompt | undefined, options: { courseId?: string } = {}) => pickPrompt(prompt, options)

  // A `?promptId=` link sets the prompt once (in the full app, when the conversation is bound), so that switching
  // conversations with the param still in the URL does not change the other conversations' prompts.
  const appliedUrlPromptId = useRef<string | null>(null)
  useEffect(() => {
    if (!urlPrompt || appliedUrlPromptId.current === urlPrompt.id) return
    if (!isEmbedded && !conversationId) return
    appliedUrlPromptId.current = urlPrompt.id
    pickPrompt(urlPrompt, { mode: 'link' })
  }, [urlPrompt, isEmbedded, conversationId])

  // The general chat has no course (and no course prompts).
  const isGeneral = !courseId || courseId === GENERAL_COURSE_ID
  const listsSettled = (isGeneral || (!!course && !isCourseFetching)) && !isMyPromptsFetching && !universityPromptsPending && !universityPromptsFailed

  // The stored prompt follows edits and is dropped when it is deleted.
  useEffect(() => {
    if (!listsSettled || !storedPrompt) return
    const freshPrompt = findListedPrompt(storedPrompt.id)
    if (!freshPrompt) {
      setStoredPrompt(undefined)
    } else if (JSON.stringify(freshPrompt) !== JSON.stringify(storedPrompt)) {
      setStoredPrompt(freshPrompt)
    }
  }, [listsSettled, storedPrompt, course, myPrompts, universityPrompts])

  // A conversation whose prompt is gone (deleted, or no longer shared) continues without one, with a notice. Only for a
  // conversation of this course: one of another course is about to be opened in its own course.
  // A closed course hides its prompts (they are not gone): its conversations are read-only and keep theirs.
  const courseClosed = course?.accessLevel === 'STUDENT_CLOSED' && course.status !== 'ACTIVATED'
  // Until the conversation's prompt is found in the lists (or cleared as missing once they have loaded). If a list fails
  // to load this stays on: the user can still stop using the prompt.
  const isPromptLoading = !!conversation && !!conversationPromptId && !activePrompt && !courseClosed
  const noticedMissingPrompt = useRef<string | null>(null)
  useEffect(() => {
    if (!listsSettled || courseClosed || !conversationId || !conversation || !conversationPromptId) return
    if (conversation.courseId !== (courseId ?? GENERAL_COURSE_ID) || findListedPrompt(conversationPromptId)) return
    conversationStore.updateMeta(conversationId, { promptId: undefined, promptName: undefined })
    const noticeKey = `${conversationId}:${conversationPromptId}`
    if (noticedMissingPrompt.current === noticeKey) return
    noticedMissingPrompt.current = noticeKey
    enqueueSnackbar(t('conversations:promptMissing'), { variant: 'info' })
  }, [listsSettled, courseClosed, conversationId, conversation, conversationPromptId, courseId, course, myPrompts, universityPrompts])

  // Just the analytics dispatch.
  useEffect(() => {
    dispatchAnalytics({
      type: 'SET_ANALYTICS_DATA',
      payload: {
        promptId: activePrompt?.id,
        promptName: activePrompt?.name,
      },
    })
  }, [activePrompt?.id])

  const createPromptMutation = useMutation({
    mutationFn: async (data: Omit<PromptCreationParams, 'userId'>) => {
      const res = await apiClient.post(`/prompts`, data)
      // A new prompt of this chat is picked (the prompt dialog stays open): a course prompt in its course's chat, others
      // in the general chat. Elsewhere the user picks it with its button, which goes to its chat.
      const created: Prompt = res.data
      const forThisChat = created.chatInstanceId ? !!course && created.chatInstanceId === course.id : isGeneral
      if (forThisChat) pickPrompt(created, { mode: 'stay' })
      refetchPrompts()
      return res.data
    },
  })

  const deletePromptMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/prompts/${id}`)
      refetchPrompts()
    },
  })

  const editPromptMutation = useMutation({
    mutationFn: async (data: PromptEditableParams & { id: string }) => {
      const res = await apiClient.put(`prompts/${data.id}`, data)
      // An edit of the open conversation's prompt applies to it; other prompts are not picked by editing them (the default
      // follows its edits once the lists have been refetched).
      if (res.data.id === activePrompt?.id) setActivePrompt(res.data)
      refetchPrompts()
      return res.data
    },
  })

  const setPromptPublishedMutation = useMutation({
    mutationFn: async ({ id, published }: { id: string; published: boolean }) => {
      const res = await apiClient.patch(`/prompts/${id}/published`, { published })
      refetchPrompts()
      return res.data
    },
  })

  const promptInfo: MessageGenerationInfo['promptInfo'] = activePrompt
    ? {
        id: activePrompt.id,
        name: activePrompt.name,
        type: 'saved',
        systemMessage: activePrompt.systemMessage,
      }
    : { type: 'custom', systemMessage: '' }

  const value = {
    activePrompt,
    defaultPrompt: storedPrompt,
    bindConversation,
    isPromptLoading,
    loadingPromptName: isPromptLoading ? conversation?.promptName : undefined,
    selectPrompt,
    setOnPromptPicked,
    handleChangePrompt,
    coursePrompts: course?.prompts || [],
    myPrompts,
    urlPrompt,
    isUrlPromptUnavailable,
    promptInfo,
    isPromptHidden,
    isPromptEditable,
    createPromptMutation: createPromptMutation.mutateAsync,
    deletePromptMutation: deletePromptMutation.mutateAsync,
    editPromptMutation: editPromptMutation.mutateAsync,
    setPromptPublishedMutation: setPromptPublishedMutation.mutateAsync,
  }

  return <PromptStateContext.Provider value={value}>{children}</PromptStateContext.Provider>
}

export const usePromptState = (): PromptSelectorStateType => {
  const context = useContext(PromptStateContext)
  if (context === undefined) {
    throw new Error('useCustomSystemMessage must be used within a CustomSystemMessageContext')
  }
  return context
}
