import React, { createContext, useContext, ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useLocalStorageState from '../../hooks/useLocalStorageState'
import { useParams, useSearchParams } from 'react-router-dom'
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

export type CreatePromptMutation = UseMutateAsyncFunction<Prompt, ApiError, Omit<PromptCreationParams, 'userId'>, unknown>
export type DeletePromptMutation = UseMutateAsyncFunction<void, ApiError, string, unknown>
export type EditPromptMutation = UseMutateAsyncFunction<Prompt, ApiError, PromptEditableParams & { id: string }, unknown>
export type SetPromptPublishedMutation = UseMutateAsyncFunction<Prompt, ApiError, { id: string; published: boolean }, unknown>

interface PromptSelectorStateType {
  /** The prompt of the open conversation (full app), or of the course's one conversation (embedded mode). */
  activePrompt: Prompt | undefined
  /** The prompt picked last in this course (`${prefix}-active-prompt`): what a new conversation starts with. */
  defaultPrompt: Prompt | undefined
  /** The full app tells which conversation is open; its prompt is then `activePrompt`. Null: no conversation (embedded). */
  bindConversation: (conversationId: string | null) => void
  /**
   * The open conversation has a prompt that is not known yet (the prompt lists are loading): `activePrompt` is undefined
   * until then, and nothing may be sent, it would go without the prompt.
   */
  isPromptLoading: boolean
  /** The stored name of the prompt that is loading, to show meanwhile. */
  loadingPromptName: string | undefined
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

export const PromptStateProvider: React.FC<{
  children: ReactNode
}> = ({ children }) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlPromptId = searchParams.get('promptId')
  const { courseId } = useParams()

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
  const [storedPrompt, setStoredPrompt] = useLocalStorageState<Prompt | undefined>(`${localStoragePrefix}-active-prompt`, undefined)
  const [conversationId, bindConversation] = useState<string | null>(null)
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

  // A `?promptId=` link sets the prompt once (in the full app, of the conversation open when it is applied), so that
  // switching conversations with the param still in the URL does not change the other conversations' prompts.
  const appliedUrlPromptId = useRef<string | null>(null)
  useEffect(() => {
    if (!urlPrompt || appliedUrlPromptId.current === urlPrompt.id) return
    if (!isEmbedded && !conversationId) return
    appliedUrlPromptId.current = urlPrompt.id
    handleChangePrompt(urlPrompt)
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
      setActivePrompt(res.data)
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
      setActivePrompt(res.data)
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
