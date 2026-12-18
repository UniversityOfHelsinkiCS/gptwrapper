import { Box, Button, CircularProgress, Drawer, Paper, Typography, useMediaQuery, useTheme } from '@mui/material'
import { Description, MapsUgc } from '@mui/icons-material'
import { enqueueSnackbar } from '../common/Snackbar'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Navigate, Outlet, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DEFAULT_MODEL, DEFAULT_STREAM_TIMEOUT, isFreeModel, ValidModelNameSchema, getModelConfig, type ValidModelName } from '../../../config'
import type { AssistantMessageV2 } from '@shared/agentChat'
import type { MessageContent, MessageGenerationInfo, ToolCallResultEvent } from '@shared/chat'
import { getLanguageValue } from '@shared/utils'
import { QUIZ_IDK, type QuizAnswer } from '@shared/quiz'
import type { QuickAction, Quote } from '@shared/quote'
import { useIsEmbedded } from '../../contexts/EmbeddedContext'
import { useChatScroll } from './useChatScroll'
import useCourse from '../../hooks/useCourse'
import { useLocalStorageStateWithURLDefault } from '../../hooks/useLocalStorageState'
import { useConversation } from '../../hooks/useConversations'
import { conversationStore, GENERAL_COURSE_ID } from '../../util/conversations/conversationStore'
import useRetryTimeout from '../../hooks/useRetryTimeout'
import useUserStatus from '../../hooks/useUserStatus'
import { invalidateUserUsage } from '../../hooks/useUserUsage'
import { useAnalyticsDispatch } from '../../stores/analytics'
import { ChatBox, type ChatBoxActions } from './ChatBox'
import { useUsageLimit } from './useUsageLimit'
import { findQuiz, quizAnswerMessage, quizResultAnnouncement, type QuizSelection } from './tools/quizAnswerContext'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import PageMain from '../common/accessibility/PageMain'
import { OutlineButtonBlack } from './general/Buttons'
import { handleCompletionStreamError } from './error'
import ToolResult from './ToolResult'
import { useChatStream } from './useChatStream'
import { sendConversationEmail, downloadDiscussionAsFile } from './api'
import { HttpChatTransport } from './chatTransport'
import { WebSocketChatTransport } from './chatSocket'
import { applyEvent } from './applyEvent'
import { type ClientChatMessage, messageToolResults, toHistoryMessages } from './messages'
import { useChatMessages } from './useChatMessages'
import { CONVERSATION_PARAM, conversationSearch, type NewConversationInput, useConversationRoute } from './useConversationRoute'
import ConversationStorageWarning from './ConversationStorageWarning'
import { ConversationSplash } from './general/ConversationSplash'
import { PromptStateProvider, usePromptState } from './PromptState'
import { selectableModel } from './ModelSelector'
import useCurrentUser from '../../hooks/useCurrentUser'
import { WarningType } from '@shared/aiApi'
import { ResetConfirmModal } from './ResetConfirmModal'
import SideBar from './SideBar'
import TemplateModal from './TemplateModal'
import PromptModalV2 from './PromptModalV2'
import { CourseViewRoutes } from './CourseView/CourseViewRoutes'
import RagModal from '../Rag/RagModal'
import HYLoadingSpinner from './general/HYLoadingSpinner'
import { SidebarOpenIcon } from './general/SidebarIcons'
import { parseFileContent } from '../../util/fileParsing'
import { ChatExpiredView } from './ChatExpiredView'
import ReadOnlyConversationView, { type ReadOnlyReason } from './ReadOnlyConversationView'
import { canManageCourse } from './util'
import { ApiErrorView } from '../common/ApiErrorView'
import NotificationBanner from '../common/NotificationBanner'
import { PromptEditorState } from '../Prompt/context'
import { usePageTitle } from '../../hooks/usePageTitle'
import { AttachFolders, parseStoredFiles, parseStoredFolders } from '../MyFiles/AttachFolders'
import { announceAttached, attachmentsFor, useAttachOpenedFolder, withAttachment, type ChatAttachments } from '../MyFiles/attachOpenedFolder'
import { useMyFilesStore } from '../MyFiles/MyFilesStoreContext'
import { activeViewerFile, FileViewerProvider, useFileViewer } from '../FileViewer/FileViewerContext'
import type { AddQuoteOptions, PendingQuote } from '../FileViewer/selectionQuote'
import SplitSeparator, { MIN_CHAT_WIDTH, useSplitRatio } from '../FileViewer/SplitSeparator'
import FileRailButton from '../FileViewer/FileRailButton'
import { rightSideLayout } from './rightSideLayout'
import { baseName } from '../../util/myFiles/paths'
import { executeFileTool } from '../../util/myFiles/agentTools'
import type { ClientTools } from './chatTransport'
import { SHORT_VIEWPORT } from '../../theme'

const QUIZ_ANNOUNCEMENT_DELAY_FROM_CHAT_BOX = 700

/**
 * Conversation rendering needs a lot of assets (mainly Katex) so we lazy load it to improve initial page load performance
 */
const Conversation = lazy(() => import('./Conversation'))
/** The file viewer renders Markdown with the same assets, so it is lazy too. */
const FileViewer = lazy(() => import('../FileViewer/FileViewer'))

// On mobile the floating buttons and the global menu are fixed at top: 10 and are ~40px tall. Starting the
// banner below them lets it use the full width instead of reserving room for the global menu.
const bannerBelowFloatingButtonsSx = { pt: '64px', pr: 2 }

/** Below this width the file viewer does not fit next to the chat: it covers the chat instead. */
const NARROW_VIEWER_QUERY = '(max-width:1099.95px)'

const ignoreModelChange = () => {}

/** Leaving a read-only conversation (New conversation, or it was deleted) goes to a new general chat conversation. */
const GENERAL_NEW_CONVERSATION = { pathname: `/${GENERAL_COURSE_ID}`, search: conversationSearch(new URLSearchParams(), { isNew: true }) }

const FOCUS_RETRY_INTERVAL = 100
// Covers the closing drawer's transition
const FOCUS_WAIT_LIMIT = 1_000

/**
 * Focuses the chat input once the closing drawer no longer hides it (MUI marks the rest of the page aria-hidden until
 * the drawer's transition ends, and its focus trap would take focus back). Then calls `then`, also when there is no
 * input to focus (e.g. a read-only conversation).
 */
const focusChatInputWhenVisible = (then?: () => void, waited = 0) => {
  const input = document.getElementById('chat-input')
  if (input?.closest('[aria-hidden="true"], [inert]') && waited < FOCUS_WAIT_LIMIT) {
    setTimeout(() => focusChatInputWhenVisible(then, waited + FOCUS_RETRY_INTERVAL), FOCUS_RETRY_INTERVAL)
    return
  }
  input?.focus()
  then?.()
}

const ChatV2Content = () => {
  const { courseId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const isEmbeddedMode = useIsEmbedded()
  const theme = useTheme()
  const chatScroll = useChatScroll()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const isNarrow = useMediaQuery(NARROW_VIEWER_QUERY)
  const isCoarsePointer = useMediaQuery('(pointer: coarse)')
  const { t, i18n } = useTranslation()
  const { promptInfo, isPromptHidden, activePrompt, defaultPrompt, bindConversation, isPromptLoading, isUrlPromptUnavailable, setOnPromptPicked } =
    usePromptState()
  const [setRetryTimeout, clearRetryTimeout] = useRetryTimeout()
  const ragHidden = activePrompt?.ragHidden

  const { processStream, streamingParts, isStreaming, setIsStreaming, streamControllerRef, detachStream, isDetached, generationInfo, hasPotentialError } =
    useChatStream({
      // `processStream` calls the `onComplete` of the render that sent the message, so `setMessages` is the setter of
      // the conversation the message was sent in, also when another conversation has been opened since (`detached`).
      onComplete: ({ message, detached }) => {
        // Counts file searches (finished document_search parts) once they are in the message.
        messageToolResults(message).forEach(() => dispatchAnalytics({ type: 'INCREMENT_FILE_SEARCHES' }))
        if (message.parts.length > 0 || message.error) {
          setMessages((prev: ClientChatMessage[]) => prev.concat(message))
          refetchStatus()
        }
        if (detached) return
        if (message.error) {
          setEndState('error')
        }
        chatScroll.autoScroll()
      },
      onText: () => {
        if (performance.now() - lastRearmRef.current > 1000) {
          armStreamTimeoutRef.current?.()
        }
        chatScroll.autoScroll()
      },
      onError: (error) => {
        handleCompletionStreamError(error, fileName)
        enqueueSnackbar(t('chat:errorInstructions'), { variant: 'error' })
        handleCancel('error')
      },
    })

  // queries
  const { data: chatInstance, isLoading: chatInstanceLoading, error: chatInstanceLoadError } = useCourse(courseId)
  const { user, isLoading: userLoading } = useCurrentUser()
  const { userStatus, isLoading: statusLoading, refetch: refetchStatus } = useUserStatus(courseId)

  // local storage states
  const localStoragePrefix = courseId ? `course-${courseId}` : 'general'
  // The model picked last (or `?model=`): the model of embedded mode, and what a new conversation starts with in the full app.
  const [defaultModel, setDefaultModel] = useLocalStorageStateWithURLDefault('model-v2', DEFAULT_MODEL, 'model', ValidModelNameSchema)

  // My files folders attached to this chat, for the agent's file tools. Experimental: over the WebSocket, not embedded.
  const myFilesStore = useMyFilesStore()
  const canAttachFolders = !isEmbeddedMode && !!myFilesStore
  const fileViewer = useFileViewer()
  const viewerTarget = myFilesStore ? fileViewer?.target ?? null : null
  const viewerMinimized = !!viewerTarget && !!fileViewer?.minimized
  const courseName = chatInstance && getLanguageValue(chatInstance.name, i18n.language)

  // A course that can no longer be used: its saved conversations open read-only (`?conversation=<id>` of a conversation
  // in this browser); without one the course redirects (no access), shows why it is closed, or is not found, as before.
  const courseStatus = chatInstanceLoadError?.response?.status
  const courseUnavailable: ReadOnlyReason | null =
    courseStatus === 403
      ? 'noAccess'
      : courseStatus === 404
        ? 'notFound'
        : chatInstance?.accessLevel === 'STUDENT_CLOSED' && chatInstance.status !== 'ACTIVATED'
          ? 'closed'
          : null
  // Only a chat that can be used remembers its conversation, and fixes or switches the conversation's model: a read-only
  // conversation keeps the model it was saved with (also while the course is still loading).
  const chatUsable = !courseUnavailable && ((courseId ?? GENERAL_COURSE_ID) === GENERAL_COURSE_ID || !!chatInstance)

  // The conversation: in the full app one of the conversation store's, picked by the URL; embedded mode keeps one
  // conversation per course in localStorage.
  // A new conversation starts with the model and the prompt picked last, and without folders.
  const newConversation = (): NewConversationInput => ({
    courseName,
    model: defaultModel,
    promptId: defaultPrompt?.id,
    promptName: defaultPrompt?.name,
    attachedFolders: [],
  })
  const stored = useConversationRoute({
    enabled: !isEmbeddedMode,
    courseId: courseId ?? 'general',
    courseName,
    newConversation,
    followExternalChanges: !isStreaming,
    remember: chatUsable,
  })
  const embedded = useChatMessages(isEmbeddedMode ? `${localStoragePrefix}-chat-messages` : null)
  const { conversationId, startNewConversation, leaveConversation } = stored
  const [messages, setMessages] = isEmbeddedMode ? embedded : [stored.messages, stored.setMessages]
  // An older conversation is read from OPFS when it is opened.
  const isConversationLoading = !isEmbeddedMode && stored.loading

  // The open conversation's model, prompt and folders (full app). Changes are saved on the conversation (also a draft's,
  // which are saved with its first message); the model and the prompt are also the defaults of new conversations.
  const conversation = useConversation(conversationId ?? undefined)
  const isConversationOfCourse = !!conversation && conversation.courseId === (courseId ?? GENERAL_COURSE_ID)

  const readOnlyReason =
    !isEmbeddedMode && courseUnavailable && isConversationOfCourse && conversationId && searchParams.get(CONVERSATION_PARAM) === conversationId
      ? courseUnavailable
      : null
  const savedModel = conversation ? selectableModel(conversation.model, user?.isAdmin) : null
  const activeModel: ValidModelName = savedModel ?? defaultModel
  const setActiveModel = (model: ValidModelName) => {
    setDefaultModel(model)
    if (conversationId) conversationStore.updateMeta(conversationId, { model })
  }

  // PromptState gives the open conversation's prompt. A prompt picked in a conversation with messages opens a new
  // conversation (one being read from OPFS has messages).
  const conversationHasMessages = messages.length > 0 || isConversationLoading
  useLayoutEffect(() => {
    bindConversation(conversationId, conversationHasMessages)
  }, [conversationId, conversationHasMessages])

  // A saved model that no longer exists or is not available to the user: the default model, with a notice.
  const noticedModel = useRef<string | null>(null)
  useEffect(() => {
    if (!chatUsable || !conversationId || !conversation || !isConversationOfCourse || !user || !conversation.model) return
    if (selectableModel(conversation.model, user.isAdmin)) return
    conversationStore.updateMeta(conversationId, { model: defaultModel })
    const noticeKey = `${conversationId}:${conversation.model}`
    if (noticedModel.current === noticeKey) return
    noticedModel.current = noticeKey
    enqueueSnackbar(t('conversations:modelUnavailable'), { variant: 'info' })
  }, [chatUsable, conversationId, conversation, isConversationOfCourse, user, defaultModel])

  const attachments = useMemo<ChatAttachments>(
    () => ({ folders: parseStoredFolders(conversation?.attachedFolders ?? []), files: parseStoredFiles(conversation?.attachedFiles ?? []) }),
    [conversation?.attachedFolders, conversation?.attachedFiles],
  )
  const setAttachments = ({ folders, files }: ChatAttachments) => {
    if (conversationId) conversationStore.updateMeta(conversationId, { attachedFolders: folders, attachedFiles: files })
  }
  // Opening a file in the viewer attaches its folder (or the file itself, in `Files`), so the agent can read it.
  useAttachOpenedFolder(canAttachFolders && !readOnlyReason ? fileViewer : null, attachments, setAttachments)

  const { tokenLimitExceeded, budgetResetsAt } = useUsageLimit(userStatus, activeModel, chatUsable ? setActiveModel : ignoreModelChange)

  // app states
  const [fileName, setFileName] = useState<string>('')
  const [messageWarning, setMessageWarning] = useState<{
    [key in WarningType]?: { message: string; ignored: boolean; tokenCount?: number; contextLimit?: number; tokenUsagePercentage?: number }
  }>({})
  const [activeToolResults, setActiveToolResults0] = useState<ToolCallResultEvent[] | undefined>()
  const [rightMenuExpanded, setRightMenuExpanded0] = useState<boolean>(false)
  // On narrow screens the open file covers the chat ('viewer') or waits behind it ('chat').
  const [narrowView, setNarrowView] = useState<'viewer' | 'chat'>('viewer')
  const [splitRatio, setSplitRatio] = useSplitRatio()
  const [resetConfirmModalOpen, setResetConfirmModalOpen] = useState<boolean>(false)
  const [hasChanges, setHasChanges] = useState(false)
  const [cacheKey, setCacheKey] = useState('')
  const [endState, setEndState] = useState<'none' | 'canceled' | 'error'>('none')
  // Options picked in the quiz of the latest message. The card and the chat box both use them: sending from either
  // answers the quiz with the chat box text as the explanation. Only valid while that message is still the latest.
  const [quizSelection, setQuizSelection] = useState<(QuizSelection & { messageIndex: number }) | null>(null)

  // Analytics
  const dispatchAnalytics = useAnalyticsDispatch()
  useEffect(() => {
    dispatchAnalytics({
      type: 'SET_ANALYTICS_DATA',
      payload: {
        model: activeModel,
        courseId,
        nMessages: messages.length,
      },
    })
  }, [messages, courseId, activeModel, dispatchAnalytics])

  // Refs
  const chatContainerRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const chatBoxRef = useRef<ChatBoxActions>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sendSeq = useRef(0) // increments per send attempt, for admin timing logs
  const armStreamTimeoutRef = useRef<(() => void) | null>(null)

  // The index of the most recent finished assistant turn, or null while none has arrived yet or while the response is still streaming.
  const latestResponseRef = useRef<HTMLDivElement | null>(null)
  const latestResponseIndex = !isStreaming && messages.length > 0 && messages[messages.length - 1].role === 'assistant' ? messages.length - 1 : null
  const [visitedResponseIndex, setVisitedResponseIndex] = useState<number | null>(null)
  const isNewResponseAvailable = latestResponseIndex !== null && latestResponseIndex !== visitedResponseIndex
  usePageTitle(courseId === 'general' ? t('chat:generalChat') : courseName)

  const handleGoToLatestResponse = () => {
    // focus the latest response so screen readers can read it out loud
    latestResponseRef.current?.focus()
    setVisitedResponseIndex(latestResponseIndex)
  }
  const lastRearmRef = useRef(0)

  const handleSendMessage = async (
    message: string,
    resendPrevious: boolean,
    ignoredWarnings: WarningType[],
    messagesToResend?: ClientChatMessage[],
    quizAnswer?: QuizAnswer,
    /** A failed answer whose run the server can continue (it has a `resumeId`). */
    failedAnswer?: AssistantMessageV2,
    quotes?: Quote[],
    quickAction?: QuickAction,
  ) => {
    // Nothing to send to yet, or the conversation's prompt is not known yet (it would be sent without it).
    if (!userStatus || isConversationLoading || isPromptLoading) return

    // The chat box shows why sending is blocked.
    if (budgetResetsAt) return

    const acualModel = activeModel
    if (tokenLimitExceeded && !isFreeModel(acualModel)) {
      enqueueSnackbar(t('chat:errorInstructions'), { variant: 'error' })
      handleCancel('error')
      return
    }

    // The full app chats over the WebSocket (needed for the My files tools), embedded mode over HTTP.
    const transport = !isEmbeddedMode ? new WebSocketChatTransport() : new HttpChatTransport()
    streamControllerRef.current = transport

    const formData = new FormData()

    // The file open in the viewer, where the user is in it now. A resent message keeps the one it was sent with.
    const viewerFile = resendPrevious ? undefined : activeViewerFile(fileViewer)

    // A file waiting in the chat box stays for the next message, it is not sent with a quiz answer.
    const file = quizAnswer ? undefined : fileInputRef.current?.files?.[0]

    // Parse file content on client side and keep it separate from the message
    let messageContent: MessageContent[] | string = message
    let parsedFileContent: string | undefined = undefined
    if (file && !resendPrevious) {
      try {
        const fileContent = await parseFileContent(file)

        if (typeof fileContent === 'string') {
          // For text/PDF files, keep content separate and don't append to message
          parsedFileContent = fileContent
        } else {
          // For images, send the prompt text and the image together as multimodal content
          messageContent = message.trim() ? [{ type: 'text', text: message }, ...fileContent] : fileContent
        }

        // Still send file to server for validation purposes
        formData.append('file', file)
      } catch (error) {
        setEndState('none')
        setIsStreaming(true)
        console.error('Error parsing file:', error)
        // Show file parsing errors as warnings in the chat box
        setMessageWarning({
          ...messageWarning,
          fileParsingError: {
            message: error instanceof Error ? error.message : 'Error parsing file',
            ignored: false,
          },
        })
        return
      }
      // Another conversation was opened while the file was read.
      if (isDetached(transport)) return
    }

    // On retry, `messages` in this closure is stale (the slice from handleRetry
    // hasn't been applied yet), so the caller passes the intended history explicitly.
    const baseMessages = messagesToResend ?? messages
    const newMessages = resendPrevious
      ? baseMessages
      : baseMessages.concat({
          role: 'user',
          content: messageContent,
          attachments: file && fileName ? fileName : undefined,
          fileContent: parsedFileContent, // Store file content separately
          quizAnswer,
          ...(quotes?.length ? { quotes } : {}),
          ...(quotes?.length && quickAction ? { quickAction } : {}),
          ...(viewerFile ? { viewerFile } : {}),
        })

    setMessages(newMessages)

    if (!quizAnswer) {
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setFileName('')
    }
    const streamCreationTimeout = getModelConfig(acualModel)?.timeoutOverride ?? DEFAULT_STREAM_TIMEOUT

    // Admin-only timing instrumentation: confirms whether timeouts really fire
    // before the configured budget and which clock ran out. Safe in production
    // since devs are admins. See investigation of fast "timeout_error" reports.
    const attemptId = ++sendSeq.current
    const armedAt = performance.now()
    const logAdminTiming = (msg: string) => {
      if (user?.isAdmin) {
        console.log(`[chat-timing] #${attemptId} ${msg}`)
      }
    }

    const armStreamTimeout = () => {
      setRetryTimeout(() => {
        logAdminTiming(
          `timeout after ${Math.round(performance.now() - lastRearmRef.current)}ms of silence (budget ${streamCreationTimeout}ms, model=${acualModel})`,
        )
        streamControllerRef.current?.abort('timeout_error')
      }, streamCreationTimeout)
      lastRearmRef.current = performance.now()
    }

    armStreamTimeoutRef.current = armStreamTimeout
    armStreamTimeout()

    setIsStreaming(true)
    setEndState('none')
    // Scroll immediately to show loading dots for better UX feedback
    // Small delay ensures React has rendered the loading message
    setTimeout(() => {
      chatScroll.beginAutoscroll()
    }, 10)

    const generationInfo: MessageGenerationInfo = {
      model: acualModel,
      promptInfo,
    }

    // The browser runs the file tools itself and checks every path the agent asks for (`agentTools.ts`). They are on
    // without attached folders too: `Outputs/` and `Agent notes/` are in every chat.
    // A quoted file's folder (or the file itself, in `Files`) joins the chat if it is not there (a new conversation, a
    // restored or detached file), so that the agent can read the file it is asked about.
    const quoted =
      canAttachFolders && quotes?.length
        ? attachmentsFor(
            quotes.map((quote) => quote.path),
            attachments,
          )
        : []
    const attached = quoted.reduce(withAttachment, attachments)
    if (quoted.length) {
      setAttachments(attached)
      quoted.forEach((attachment) => announceAttached(t, attachment))
    }
    const clientTools: ClientTools | undefined = canAttachFolders
      ? {
          attachedFolders: attached.folders,
          attachedFiles: attached.files,
          execute: (name, toolInput) => executeFileTool(myFilesStore, attached.folders, name, toolInput, { attachedFiles: attached.files }),
        }
      : undefined

    try {
      const res = await transport.start({
        clientTools,
        formData,
        input: {
          options: {
            generationInfo,
            chatMessages: toHistoryMessages(newMessages),
            ignoredWarnings,
            resumeRunId: failedAnswer?.resumeId,
          },
          courseId: courseId !== 'general' ? courseId : undefined,
        },
      })

      logAdminTiming(`headers received after ${Math.round(performance.now() - armedAt)}ms`)

      // Another conversation was opened while the run started: the message stays in its conversation, unanswered.
      if (isDetached(transport)) return

      if ('error' in res) {
        console.error('API error:', res)
        handleCompletionStreamError(res, fileName)
        handleCancel('error')
        // A 403 'Usage limit reached' means the status is stale: refetch it to show the blocked state.
        refetchStatus()
        return
      }

      const newWarnings = { ...messageWarning }

      if ('warnings' in res) {
        res.warnings.forEach((warning) => {
          newWarnings[warning.warningType] = {
            message: warning.warning,
            ignored: false,
            tokenCount: 'tokenCount' in warning ? warning.tokenCount : undefined,
            contextLimit: 'contextLimit' in warning ? warning.contextLimit : undefined,
            tokenUsagePercentage: 'tokenUsagePercentage' in warning ? warning.tokenUsagePercentage : undefined,
          }
        })
        clearRetryTimeout()
      }

      ignoredWarnings.forEach((type) => {
        if (newWarnings[type]) {
          delete newWarnings[type]
        }
      })
      setMessageWarning(newWarnings)

      if (Object.keys(newWarnings).length > 0) {
        return
      }

      if ('events' in res) {
        await processStream(res.events, generationInfo, failedAnswer?.parts, transport)
        // A detached run's timer was cleared already; the one running now belongs to the next run.
        if (!isDetached(transport)) clearRetryTimeout()
        invalidateUserUsage()
      } else {
        console.error('API error: No stream in response')
        handleCancel('error')
        enqueueSnackbar(t('chat:errorInstructions'), { variant: 'error' })
      }
    } catch (err: any) {
      if (isDetached(transport)) {
        invalidateUserUsage()
        return
      }
      const abortReason = transport.signal.reason
      const wasTimeout = abortReason === 'timeout_error'
      if (wasTimeout) {
        setMessages((prev: ClientChatMessage[]) => prev.concat({ role: 'assistant', parts: [], error: 'timeout_error', generationInfo }))
      } else {
        console.error(err)
      }
      handleCancel(abortReason === 'user_aborted' ? 'canceled' : 'error')
      invalidateUserUsage()
    }
  }

  /** Clears the per-chat UI state, for a cleared or newly opened conversation. */
  const resetChatUi = () => {
    setActiveToolResults0(undefined)
    setRightMenuExpanded0(false)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    setFileName('')
    setMessageWarning({})
    setEndState('none')
    setQuizSelection(null)
    chatBoxRef.current?.clearQuote()
    clearRetryTimeout()
    dispatchAnalytics({ type: 'RESET_CHAT' })
  }

  // Opening another conversation (a new one, or another one by the URL) stops the run, which saves its answer so far
  // into the conversation it was started in, and clears the per-chat UI state. The opened conversation's latest answer
  // is not yet visited.
  const shownConversationId = useRef(conversationId)
  // Whether the user has opened another conversation since the page loaded (a file restored then keeps the sidebar).
  const switchedConversation = useRef(false)
  // A conversation opens at its latest message: on load, on switching, and once a cold one has been read.
  const scrollToLatestPending = useRef(true)
  useLayoutEffect(() => {
    if (shownConversationId.current === conversationId) return
    shownConversationId.current = conversationId
    switchedConversation.current = true
    detachStream()
    resetChatUi()
    setVisitedResponseIndex(null)
    scrollToLatestPending.current = true
  }, [conversationId])
  const pageLoading = statusLoading || userLoading || chatInstanceLoading
  // A conversation picked from the list is announced once its messages have been read. On wide screens focus stays in
  // the list, so that the user can go on browsing it. On narrow screens the drawer closes and focus moves to the chat
  // input, to continue the conversation; the announcement tells which conversation it is. One that cannot be read is
  // announced by its error instead.
  const pickedConversation = useRef<{ id: string; title: string; focusInput: boolean } | null>(null)
  const drawerFocusesChatInput = useRef(false)
  useEffect(() => {
    const picked = pickedConversation.current
    if (!picked) return
    if (picked.id !== conversationId) {
      pickedConversation.current = null
      if (picked.focusInput) focusChatInputWhenVisible()
      return
    }
    if (!stored.ready || pageLoading) return
    pickedConversation.current = null
    const announce = () => announceToScreenReader(t('conversations:opened', { title: picked.title, interpolation: { escapeValue: false } }))
    if (picked.focusInput) focusChatInputWhenVisible(announce)
    else announce()
  }, [conversationId, isConversationLoading, stored.ready, pageLoading])
  // Whether the chat (or a view in its place) has been shown since the page loaded.
  const chatShown = useRef(false)
  if (!pageLoading) chatShown.current = true
  useLayoutEffect(() => {
    if (!scrollToLatestPending.current || isConversationLoading || pageLoading) return
    scrollToLatestPending.current = false
    // A narrow-screen file covering the chat: the chat comes back at the latest message (scrollTo clamps).
    if (chatHidden.current) chatScrollY.current = Number.MAX_SAFE_INTEGER
    else window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })
  }, [conversationId, isConversationLoading, pageLoading])
  // The browser's own restoring on Back / forward (and reload) would move the opened conversation back to where the
  // page was scrolled when that history entry was left.
  useEffect(() => {
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [])

  /**
   * New conversation: in the full app right away (the previous one stays in the history), in embedded mode after a
   * confirmation. The full app's new conversations are in the general chat, also from a course's chat (and from a
   * read-only conversation, whose course cannot be chatted in): a conversation is in a course only when it is started
   * with a prompt of the course (see `selectPrompt`).
   */
  const handleNewConversation = () => {
    if (isEmbeddedMode) {
      handleResetRequest()
      return
    }
    // When the URL already shows a new conversation nothing is opened, so the UI state is cleared here.
    resetChatUi()
    if ((courseId ?? GENERAL_COURSE_ID) === GENERAL_COURSE_ID && !readOnlyReason) startNewConversation()
    else navigate(GENERAL_NEW_CONVERSATION)
    // The drawer of narrow screens would cover the new conversation.
    if (isMobile) setSideBarOpen(false)
    document.getElementById('chat-input')?.focus()
  }

  const leaveDeletedConversation = () => {
    if (readOnlyReason) {
      navigate(GENERAL_NEW_CONVERSATION, { replace: true })
      return
    }
    resetChatUi()
    leaveConversation()
  }

  // The sidebar's conversation list (full app only).
  const conversationListProps = isEmbeddedMode
    ? undefined
    : {
        openConversationId: conversationId,
        streamingConversationId: isStreaming ? conversationId : null,
        // The drawer of narrow screens would cover the conversation.
        onPick: (picked: { id: string; title: string }) => {
          if (isMobile) drawerFocusesChatInput.current = true
          if (picked.id !== conversationId) pickedConversation.current = { ...picked, focusInput: isMobile }
          else if (isMobile) focusChatInputWhenVisible()
          if (isMobile) setSideBarOpen(false)
        },
        // Deleting the open conversation opens a new one in its place (Back does not return to the deleted one).
        onOpenConversationDeleted: () => leaveDeletedConversation(),
      }

  /** Embedded mode's New conversation: asks first, unless the user has turned the confirmation off. */
  const handleResetRequest = () => {
    if (user?.preferences?.skipNewConversationConfirm) {
      handleReset({ sendEmail: false, downloadFile: false, downloadFormat: 'md' })
    } else {
      setResetConfirmModalOpen(true)
    }
  }

  const handleReset = async ({
    sendEmail,
    downloadFile,
    downloadFormat,
  }: {
    sendEmail: boolean
    downloadFile: boolean
    downloadFormat: 'md' | 'docx' | 'pdf' | 'txt'
  }) => {
    if (sendEmail && user?.email) {
      try {
        await sendConversationEmail(messages, t)
        enqueueSnackbar(t('email:success'), { variant: 'success' })
      } catch (error) {
        console.error('Failed to send conversation email:', error)
        enqueueSnackbar(t('email:failure'), { variant: 'error' })
      }
    }

    if (downloadFile) {
      try {
        await downloadDiscussionAsFile(messages, t, downloadFormat, i18n.language)
        enqueueSnackbar(t('download:success'), { variant: 'success' })
      } catch (error) {
        console.error('Failed to download conversation:', error)
        enqueueSnackbar(t('download:failure'), { variant: 'error' })
      }
    }

    setResetConfirmModalOpen(false)

    streamControllerRef.current?.abort('conversation_cleared')
    setMessages([])
    resetChatUi()
  }

  const handleCancel = (reason: 'canceled' | 'error' = 'canceled') => {
    setMessageWarning({})
    setIsStreaming(false)
    clearRetryTimeout()
    setEndState(reason)
    document.getElementById('chat-input')?.focus()
  }

  const lastMessage = messages.at(-1)
  const openQuizSelection =
    quizSelection &&
    quizSelection.selected.length > 0 &&
    !isStreaming &&
    quizSelection.messageIndex === messages.length - 1 &&
    lastMessage?.role === 'assistant'
      ? quizSelection
      : null
  const openQuiz = openQuizSelection && lastMessage?.role === 'assistant' ? findQuiz(lastMessage.parts, openQuizSelection.callId) : null
  const quizPrompt = openQuiz && openQuizSelection ? (openQuizSelection.selected.includes(QUIZ_IDK) ? 'unclear' : 'reasoning') : null

  const handleQuizSelect = useCallback((selection: QuizSelection) => setQuizSelection({ ...selection, messageIndex: messages.length - 1 }), [messages.length])
  const handleQuizSubmit = useCallback(() => chatBoxRef.current?.submit(), [])

  /**
   * A quote from the file viewer goes to the chat box (the composer), as a chip or sent right away (a quick action).
   * On narrow screens the viewer covers the chat, so the view switches to the chat first (the chat box focuses its input).
   */
  const addQuote = useCallback(
    (pending: PendingQuote, options?: AddQuoteOptions) => {
      if (isNarrow) flushSync(() => setNarrowView('chat'))
      chatBoxRef.current?.addQuote(pending, options)
    },
    [isNarrow],
  )

  /**
   * Sends the chat box text: as the explanation of the quiz answer while an option is picked, otherwise as a message
   * (with its quotes). A message with quotes is never a quiz answer (a quick action can be sent while an option is picked).
   */
  const handleChatBoxSubmit = (message: string, quotes?: Quote[], quickAction?: QuickAction) => {
    if (quotes || !openQuizSelection || !openQuiz) {
      handleSendMessage(message, false, [], undefined, undefined, undefined, quotes, quickAction)
      return
    }
    const explanation = message.trim().slice(0, 10_000)
    const answer: QuizAnswer = { callId: openQuizSelection.callId, selected: openQuizSelection.selected, ...(explanation ? { explanation } : {}) }
    setQuizSelection(null)

    // Sent from the chat box, the screen reader first reacts to Enter and the field being emptied, which cuts
    // off an announcement made right away, so it waits for that.
    const announcement = lastMessage?.role === 'assistant' ? quizResultAnnouncement(lastMessage.parts, answer, t) : ''
    if (announcement) {
      const fromChatBox = document.activeElement?.id === 'chat-input'
      setTimeout(() => announceToScreenReader(announcement), fromChatBox ? QUIZ_ANNOUNCEMENT_DELAY_FROM_CHAT_BOX : 0)
    }
    handleSendMessage(quizAnswerMessage(openQuiz, answer, t), false, [], undefined, answer)
  }

  const handleRetry = (messageIndex: number) => {
    const newMessages = messages.slice(0, messageIndex)
    setMessages(newMessages)

    // A failed run the server still has continues from the step that failed (finished tool calls are not run
    // again) and the answer keeps its parts; otherwise the server starts over.
    const failed = messages[messageIndex]
    const failedAnswer = failed?.role === 'assistant' && failed.resumeId ? failed : undefined

    // Pass the sliced history explicitly: setMessages is async, so the closure
    // inside handleSendMessage would otherwise still see the errored message.
    handleSendMessage('', true, [], newMessages, undefined, failedAnswer)
  }

  // Handle layout shift when right menu opens (tool result becomes visible)
  const prevScrollYProportional = useRef(0)
  const handleLayoutShift = useCallback(() => {
    // Save the current proportional scroll position
    prevScrollYProportional.current = window.scrollY / document.body.scrollHeight

    // Set timeout to restore after layout change
    setTimeout(() => {
      const scrollY = prevScrollYProportional.current * document.body.scrollHeight
      window.scrollTo(0, scrollY)
    }, 0)
  }, [])

  const openToolResults = useCallback(
    (toolResults: ToolCallResultEvent[]) => {
      handleLayoutShift()
      setActiveToolResults0(toolResults)
      setRightMenuExpanded0(true)
    },
    [handleLayoutShift],
  )

  const setRightMenuExpanded = useCallback(
    (expanded: boolean) => {
      handleLayoutShift()
      setRightMenuExpanded0(expanded)
    },
    [handleLayoutShift],
  )

  const latestToolResults = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]
      if (message.role !== 'assistant') continue
      const toolResults = messageToolResults(message)
      if (toolResults.length > 0) return toolResults
    }
    return undefined
  }, [messages])
  const shownToolResults = activeToolResults ?? latestToolResults

  // Marks the response that may have failed while waiting to see whether the stream recovers
  const shownStreamingParts = useMemo(
    () => (hasPotentialError ? applyEvent(streamingParts, { type: 'text.delta', path: [], text: ' ⚠️' }) : streamingParts),
    [hasPotentialError, streamingParts],
  )

  // layout
  const canShowToolResults = canManageCourse(chatInstance) || !(isPromptHidden || ragHidden) || activePrompt?.userId === user?.id
  const hasToolResults = !!shownToolResults && shownToolResults.length > 0 && canShowToolResults
  // Wide screens show an open file next to the chat (`splitView`), narrow ones over it (`narrowViewerShown`). A
  // minimized file waits in the rail on wide screens, and behind the chat on narrow ones.
  const splitView = !!viewerTarget && !isNarrow
  const narrowViewerShown = !!viewerTarget && isNarrow && narrowView === 'viewer' && !viewerMinimized
  // The file viewer and the sources panel share the right slot: whichever is expanded takes it, the other one waits in
  // the rail.
  const rightSide = rightSideLayout({
    splitView,
    minimized: viewerMinimized,
    hasSources: hasToolResults,
    sourcesExpanded: rightMenuExpanded,
    isMobile,
  })
  const slotShown = rightSide.slot !== null
  const sourcesInSlot = rightSide.slot === 'sources'
  const toolResultsKey = shownToolResults?.map((toolResult) => toolResult.callId).join(',')
  const defaultCollapsedSidebar = user?.preferences?.collapsedSidebarDefault ?? false
  const showFloatingButtons = isMobile && !isEmbeddedMode
  const [sideBarOpen, setSideBarOpen] = useState<boolean>(() => {
    return isMobile || isEmbeddedMode ? false : !defaultCollapsedSidebar
  })
  // Like New conversation, picking a prompt closes the drawer of narrow screens, which would cover the chat it opens.
  useEffect(() => {
    if (isEmbeddedMode || !isMobile) return
    setOnPromptPicked(() => setSideBarOpen(false))
    return () => setOnPromptPicked(null)
  }, [isEmbeddedMode, isMobile, setOnPromptPicked])
  const rightPanelContentWidth = rightSide.sourcesPanel === 'expanded' ? 'var(--right-menu-width)' : 'var(--sidebar-width-collapsed)'
  const railShown = rightSide.railFile || rightSide.sourcesPanel === 'collapsed'

  useEffect(() => {
    if (!isEmbeddedMode) return
    // embedded chat has little room, so its always visible collapsed sidebar is narrower than normally
    document.documentElement.style.setProperty('--sidebar-width-collapsed', '44px')
    document.documentElement.style.setProperty('--sidebar-collapsed-button-padding', '6px')
    return () => {
      document.documentElement.style.removeProperty('--sidebar-width-collapsed')
      document.documentElement.style.removeProperty('--sidebar-collapsed-button-padding')
    }
  }, [isEmbeddedMode])

  // Opening a file collapses the sidebar to its rail (it is not restored on close), shows the file on narrow screens
  // and takes the right slot back from the sources panel. A file restored on opening a conversation of another course
  // (`focusOnOpen` false: its course remembers an open file) leaves the sidebar as it is; only the user's own open, or a
  // file restored when the page loads, collapses it. A file restored minimized waits in the rail and needs no room, so
  // it leaves the sidebar too.
  const viewerOpenedByUser = !!fileViewer?.focusOnOpen
  useEffect(() => {
    if (!viewerTarget) return
    if (viewerOpenedByUser || (!switchedConversation.current && !viewerMinimized)) setSideBarOpen(false)
    setNarrowView('viewer')
    setRightMenuExpanded0(false)
  }, [viewerTarget])

  // The chat's scroll position, kept while a narrow-screen file covers the chat and restored when the chat comes back.
  const chatScrollY = useRef(0)
  const chatHidden = useRef(false)
  chatHidden.current = narrowViewerShown
  useEffect(() => {
    if (!viewerTarget || !isNarrow) return
    const onScroll = () => {
      if (!chatHidden.current) chatScrollY.current = window.scrollY
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [viewerTarget, isNarrow])
  const wasChatHidden = useRef(false)
  useLayoutEffect(() => {
    if (wasChatHidden.current && !narrowViewerShown) window.scrollTo(0, chatScrollY.current)
    wasChatHidden.current = narrowViewerShown
  }, [narrowViewerShown])

  // The global menu floats at the top right; keep it clear of the rail and of the right slot.
  const [slotWidth, setSlotWidth] = useState<number | null>(null)
  const railOffset = railShown ? 'var(--sidebar-width-collapsed)' : null
  const globalMenuOffset = slotShown && slotWidth !== null ? (railOffset ? `calc(${slotWidth}px + ${railOffset})` : `${slotWidth}px`) : railOffset
  useEffect(() => {
    if (!globalMenuOffset) return
    document.documentElement.style.setProperty('--global-menu-right-offset', globalMenuOffset)
    return () => {
      document.documentElement.style.removeProperty('--global-menu-right-offset')
    }
  }, [globalMenuOffset])

  useEffect(() => {
    if (!isEmbeddedMode) return
    const rootStyle = document.documentElement.style
    rootStyle.setProperty('--snackbar-left', 'var(--sidebar-width-collapsed)')
    return () => {
      rootStyle.removeProperty('--snackbar-left')
    }
  }, [isEmbeddedMode])

  // Browsers scroll a focused element clear of these, see scroll-padding in GlobalStyles.tsx (WCAG 2.4.11)
  useEffect(() => {
    if (!showFloatingButtons) return
    document.documentElement.style.setProperty('--floating-top', bannerBelowFloatingButtonsSx.pt)
    return () => {
      document.documentElement.style.removeProperty('--floating-top')
    }
  }, [showFloatingButtons])

  const chatColumnRef = useRef<HTMLDivElement | null>(null)
  const slotRef = useRef<HTMLDivElement | null>(null)
  const viewerBoxRef = useRef<HTMLDivElement | null>(null)
  const railFileButtonRef = useRef<HTMLButtonElement | null>(null)
  const measureSlot = useCallback((node: HTMLDivElement | null) => {
    slotRef.current = node
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setSlotWidth(node.offsetWidth))
    observer.observe(node)
    return () => {
      observer.disconnect()
      slotRef.current = null
      setSlotWidth(null)
    }
  }, [])
  // The separator splits the space from the start of the chat column to the end of the right slot.
  const getSplitRange = useCallback(() => {
    const chat = chatColumnRef.current?.getBoundingClientRect()
    const slot = slotRef.current?.getBoundingClientRect()
    return chat && slot ? { start: chat.left, end: slot.right } : null
  }, [])

  const focusViewer = () => viewerBoxRef.current?.querySelector<HTMLElement>('[data-testid="file-viewer"]')?.focus()

  // Minimizing moves focus to the rail button that expands the file again.
  const minimizeViewer = useCallback(() => {
    flushSync(() => fileViewer?.minimize())
    railFileButtonRef.current?.focus()
  }, [fileViewer])

  // Expanding takes the slot back from the sources.
  const expandViewer = () => {
    flushSync(() => {
      fileViewer?.expand()
      setRightMenuExpanded(false)
    })
    focusViewer()
  }

  const switchFile = useCallback((path: string) => fileViewer?.open({ path }, 'chat_files'), [fileViewer])

  // Removing the last file closes the viewer: the focus goes to the chat box.
  const removeFile = useCallback(
    (path: string) => {
      const last = fileViewer?.files.length === 1 && fileViewer.files[0] === path
      flushSync(() => fileViewer?.remove(path))
      if (last) document.getElementById('chat-input')?.focus()
      announceToScreenReader(t('fileViewer:fileRemoved', { name: baseName(path), interpolation: { escapeValue: false } }))
    },
    [fileViewer, t],
  )

  const showNarrowChat = useCallback(() => {
    flushSync(() => setNarrowView('chat'))
    document.getElementById('chat-input')?.focus()
  }, [])

  const showNarrowViewer = () => {
    flushSync(() => {
      setNarrowView('viewer')
      fileViewer?.expand()
    })
    focusViewer()
  }

  // Closing the sources brings the viewer back, unless it is minimized: then both wait in the rail.
  const closeSourcesInSlot = () => {
    flushSync(() => setRightMenuExpanded(false))
    if (viewerMinimized) document.getElementById('right-sidebar-toggle')?.focus()
    else focusViewer()
  }

  const measureChatBoxHeight = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const observer = new ResizeObserver(() => root.style.setProperty('--chatbox-height', `${node.offsetHeight}px`))
    observer.observe(node)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--chatbox-height')
    }
  }, [])

  const noAccess = chatInstanceLoadError?.response?.status === 403 || isUrlPromptUnavailable

  useEffect(() => {
    if (noAccess && !readOnlyReason) {
      enqueueSnackbar(t('error:noCourseAccess'), { variant: 'error' })
    }
  }, [noAccess, readOnlyReason])

  // The sidebar column: the same in the chat, in a read-only conversation and while a course loads. The key keeps it
  // mounted between them.
  const sideBarColumn = (
    <Box key="sidebar" sx={{ gridColumn: 'sidebar', gridRow: '1 / span 2' }}>
      {/* Embedded chat keeps the collapsed sidebar visible so that no floating buttons cover the conversation */}
      {isEmbeddedMode && <SideBar open={false} setOpen={setSideBarOpen} user={user} handleReset={handleNewConversation} messages={messages} />}
      {isEmbeddedMode || isMobile ? (
        <Drawer
          open={sideBarOpen}
          onClose={() => {
            setSideBarOpen(!sideBarOpen)
          }}
          sx={{ '& .MuiDrawer-paper': { maxWidth: '100vw' } }}
          ModalProps={{ disableRestoreFocus: drawerFocusesChatInput.current }}
          slotProps={{
            transition: {
              onExited: () => {
                drawerFocusesChatInput.current = false
              },
            },
          }}
        >
          <SideBar
            open={true} // always open in drawer
            autoFocus
            setOpen={setSideBarOpen}
            user={user}
            handleReset={handleNewConversation}
            messages={messages}
            conversations={conversationListProps}
            readOnly={!!readOnlyReason}
          />
        </Drawer>
      ) : (
        <SideBar
          open={sideBarOpen}
          setOpen={setSideBarOpen}
          user={user}
          handleReset={handleNewConversation}
          messages={messages}
          conversations={conversationListProps}
          readOnly={!!readOnlyReason}
        />
      )}
    </Box>
  )

  const floatingButtons = showFloatingButtons && (
    <Box
      sx={{
        position: 'fixed',
        left: 15,
        top: 10,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        zIndex: 999,
        [SHORT_VIEWPORT]: { position: 'absolute' },
      }}
    >
      <OutlineButtonBlack onClick={() => setSideBarOpen(true)} aria-label={t('sidebar:open')} data-testid="left-panel-open">
        <SidebarOpenIcon />
      </OutlineButtonBlack>
      <OutlineButtonBlack onClick={handleNewConversation} aria-label={t('sidebar:chatNew')} data-testid="new-conversation-button">
        <MapsUgc fontSize="small" />
      </OutlineButtonBlack>
    </Box>
  )

  if (readOnlyReason && conversation) {
    const courseLabel = courseName || conversation.courseName || conversation.courseId
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: '[sidebar] auto [chat] minmax(0, 1fr)', gridTemplateRows: 'auto 1fr' }}>
        <NotificationBanner sx={[{ gridColumn: 'chat', gridRow: 1 }, showFloatingButtons ? bannerBelowFloatingButtonsSx : {}]} />
        {sideBarColumn}
        <PageMain sx={{ gridColumn: 'chat', gridRow: 2, minWidth: 0 }}>
          <Box data-skip-target tabIndex={-1} sx={{ minWidth: 0, width: '100%', maxWidth: '1000px', mx: 'auto', '&:focus-visible': { outline: 'none' } }}>
            {floatingButtons}
            <ReadOnlyConversationView
              reason={readOnlyReason}
              conversation={conversation}
              messages={messages}
              loading={isConversationLoading}
              courseLabel={courseLabel}
              isMobile={isMobile}
              onDeleted={leaveDeletedConversation}
            />
          </Box>
        </PageMain>
      </Box>
    )
  }

  if (noAccess) {
    return <Navigate to="/general" replace />
  }

  if (chatInstanceLoadError) {
    return (
      <PageMain>
        <NotificationBanner />
        <ApiErrorView error={chatInstanceLoadError} />
      </PageMain>
    )
  }

  // No banner while loading, it would jump next to the side panel once the chat renders. Once the chat has been shown,
  // the sidebar stays while another course loads: opening one of its conversations does not make the sidebar blink (or
  // its list lose its scroll). On the first load the sidebar waits too, as its open state may still change (a restored
  // file collapses it).
  if (pageLoading && !chatShown.current) {
    return (
      <PageMain>
        <HYLoadingSpinner />
      </PageMain>
    )
  }
  if (pageLoading)
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: '[sidebar] auto [chat] minmax(0, 1fr)', gridTemplateRows: 'auto 1fr' }}>
        {sideBarColumn}
        <PageMain sx={{ gridColumn: 'chat', gridRow: '1 / span 2', minWidth: 0 }}>
          <HYLoadingSpinner />
        </PageMain>
      </Box>
    )

  if (chatInstance?.accessLevel === 'STUDENT_CLOSED' && chatInstance.status !== 'ACTIVATED') {
    return (
      <PageMain>
        <NotificationBanner />
        <ChatExpiredView status={chatInstance.status} chatInstance={chatInstance} />
      </PageMain>
    )
  }

  // Columns: sidebar, chat, separator, file viewer slot, right rail. The empty ones are 0 wide. With a file open, the
  // chat and the slot split the space by the separator's ratio (40/60 by default); a narrow-screen file covers the chat.
  // The fr values are scaled up so that rounding never leaves their sum below 1 (which would leave space unused).
  const chatTrack = narrowViewerShown ? '0px' : slotShown ? `minmax(${MIN_CHAT_WIDTH}px, ${splitRatio * 100}fr)` : 'minmax(0, 1fr)'
  const slotTrack = slotShown ? `minmax(0, ${(1 - splitRatio) * 100}fr)` : narrowViewerShown ? 'minmax(0, 1fr)' : '0px'

  // Landmarks in DOM order: the app notifications region, the sidebar <aside>, and <main> with the chat, the file viewer
  // and the sources. The notifications concern the whole app, so they come before the sidebar and are not in main.
  // main spans every column after the sidebar and shares the grid as a subgrid, so the banner still sits above the chat
  // column only and the viewer and the rail start at the top. main has no item in the banner's cell.
  return (
    <Box
      sx={{
        minHeight: '100vh',
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: `[sidebar] auto [chat] ${chatTrack} [separator] auto [slot] ${slotTrack} [rail] auto`,
        gridTemplateRows: 'auto 1fr',
      }}
    >
      {/* First in the focus order, above the chat */}
      <NotificationBanner
        sx={[{ gridColumn: 'chat', gridRow: 1 }, showFloatingButtons ? bannerBelowFloatingButtonsSx : {}, narrowViewerShown ? { display: 'none' } : {}]}
      />
      {/* Chat side panel column -------------------------------------------------------------------------------------------*/}
      {sideBarColumn}
      <PageMain
        sx={{
          gridColumn: 'chat / -1',
          gridRow: '1 / -1',
          minWidth: 0,
          display: 'grid',
          gridTemplateColumns: 'subgrid',
          gridTemplateRows: 'subgrid',
        }}
      >
        {/* Chat view column ------------------------------------------------------------------------------------------------ */}
        <Box
          ref={chatColumnRef}
          id="chat-column"
          sx={{
            gridColumn: 'chat',
            gridRow: 2,
            minWidth: 0,
            display: narrowViewerShown ? 'none' : 'flex',
            flexDirection: 'column',
          }}
        >
          <Box
            ref={chatContainerRef}
            data-skip-target
            tabIndex={-1}
            sx={{
              '&:focus-visible': { outline: 'none' },
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              // the parent flex column already gets the space left over by the side panels
              width: '100%',
              maxWidth: '1080px',
              marginLeft: 'auto',
              marginRight: 'auto',
            }}
          >
            {floatingButtons}
            <Box
              sx={{
                height: '100%',
                width: '100%',
                margin: '0 auto',
                overflow: 'hidden',
                paddingLeft: '0rem',
                paddingRight: '0rem',
                paddingTop: '0rem',
                maxWidth: '1000px',
              }}
              ref={scrollRef}
              aria-busy={isConversationLoading || undefined}
            >
              {chatInstance?.saveDiscussions && (
                <Paper
                  variant="outlined"
                  sx={{
                    padding: 2,
                    mt: showFloatingButtons ? 6 : 2,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <Typography component="h2" variant="body1" fontWeight={600}>
                      {t('course:isSavedNotOptOut')}
                    </Typography>
                  </Box>
                </Paper>
              )}

              {isConversationLoading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                  <CircularProgress aria-label={t('conversations:loading')} data-testid="conversation-loading" />
                </Box>
              ) : (
                <Conversation
                  initial={
                    <ConversationSplash
                      courseName={courseName}
                      courseDate={chatInstance?.activityPeriod}
                      promptName={promptInfo?.type === 'saved' ? promptInfo.name : undefined}
                    />
                  }
                  messages={messages}
                  streamingParts={shownStreamingParts}
                  generationInfo={generationInfo}
                  isStreaming={isStreaming}
                  endState={endState}
                  setActiveToolResults={canShowToolResults ? openToolResults : undefined}
                  isMobile={isMobile}
                  onRetry={handleRetry}
                  quizSelection={openQuizSelection}
                  onQuizSelect={handleQuizSelect}
                  onQuizSubmit={handleQuizSubmit}
                  latestResponseIndex={latestResponseIndex}
                  latestResponseRef={latestResponseRef}
                />
              )}
            </Box>
            <Box
              ref={measureChatBoxHeight}
              sx={{
                width: '100%',
                position: 'sticky',
                bottom: 0,
                [SHORT_VIEWPORT]: { position: 'static' },
              }}
            >
              <Box
                sx={{
                  padding: isMobile ? '0rem 1rem 1rem 1rem' : '0rem 2rem 2rem 2rem',
                }}
              >
                {isNarrow && viewerTarget && !narrowViewerShown && (
                  <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<Description />}
                      onClick={showNarrowViewer}
                      data-testid="file-viewer-show"
                      sx={{ textTransform: 'none', backgroundColor: '#FFFFFFAA', backdropFilter: 'blur(10px)' }}
                    >
                      {t('fileViewer:backToFile', { name: baseName(viewerTarget.path), interpolation: { escapeValue: false } })}
                    </Button>
                  </Box>
                )}
                <ChatBox
                  disabled={isStreaming}
                  sendBlocked={isConversationLoading || isPromptLoading}
                  isTokenLimitExceeded={tokenLimitExceeded}
                  budgetResetsAt={budgetResetsAt}
                  fileInputRef={fileInputRef}
                  fileName={fileName}
                  setFileName={setFileName}
                  messageWarning={messageWarning}
                  handleCancel={handleCancel}
                  handleContinue={(_, ignoredWarnings) => {
                    handleSendMessage('', true, ignoredWarnings)
                    document.getElementById('chat-input')?.focus()
                  }}
                  handleSubmit={handleChatBoxSubmit}
                  handleReset={handleNewConversation}
                  handleStop={() => {
                    streamControllerRef.current?.abort('user_aborted')
                    setEndState('canceled')
                  }}
                  isMobile={isMobile}
                  currentModel={activeModel}
                  setModel={setActiveModel}
                  isNewResponseAvailable={isNewResponseAvailable}
                  onGoToLatestResponse={handleGoToLatestResponse}
                  quizPrompt={quizPrompt}
                  actionsRef={chatBoxRef}
                  notice={isEmbeddedMode ? undefined : <ConversationStorageWarning />}
                  folderControls={
                    canAttachFolders && myFilesStore ? (
                      <AttachFolders
                        store={myFilesStore}
                        attached={attachments}
                        onChange={setAttachments}
                        onUploadFromComputer={() => fileInputRef.current?.click()}
                      />
                    ) : undefined
                  }
                />
              </Box>
            </Box>
          </Box>
        </Box>
        {/* File viewer slot ------------------------------------------------------------------------------------------------ */}
        {/* Kept in the same place in every layout, so the viewer keeps its file and position when the layout changes. */}
        {viewerTarget && myFilesStore && (
          <>
            {slotShown && (
              <SplitSeparator
                value={splitRatio}
                onChange={setSplitRatio}
                getRange={getSplitRange}
                controls="chat-column"
                sx={{ gridColumn: 'separator', gridRow: '1 / span 2', alignSelf: 'start' }}
              />
            )}
            <Box
              ref={measureSlot}
              data-testid="file-viewer-slot"
              sx={{
                gridColumn: 'slot',
                gridRow: '1 / span 2',
                alignSelf: 'start',
                minWidth: 0,
                height: '100vh',
                position: 'sticky',
                top: 0,
                display: slotShown || narrowViewerShown ? 'flex' : 'none',
                flexDirection: 'column',
              }}
            >
              <Box ref={viewerBoxRef} sx={{ flex: 1, minHeight: 0, display: rightSide.slot === 'viewer' || narrowViewerShown ? 'block' : 'none' }}>
                <Suspense fallback={null}>
                  <FileViewer
                    store={myFilesStore}
                    target={viewerTarget}
                    onMinimize={isNarrow ? undefined : minimizeViewer}
                    focusOnOpen={fileViewer?.focusOnOpen}
                    files={fileViewer?.files}
                    onSwitchFile={switchFile}
                    onRemoveFile={removeFile}
                    onAddQuote={addQuote}
                    quickActionsDisabled={isStreaming}
                    floatingToolbar={!isNarrow && !isCoarsePointer}
                    onBackToChat={isNarrow ? showNarrowChat : undefined}
                  />
                </Suspense>
              </Box>
              {sourcesInSlot && shownToolResults && (
                <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper' }}>
                  <ToolResult key={toolResultsKey} toolResults={shownToolResults} open onToggle={closeSourcesInSlot} />
                </Box>
              )}
            </Box>
          </>
        )}
        {/* FileSearchResults columns ----------------------------------------------------------------------------------------------- */}
        {isMobile ? (
          <Drawer
            anchor="right"
            open={hasToolResults && rightMenuExpanded}
            onClose={() => setRightMenuExpanded(false)}
            sx={{
              '& .MuiDrawer-paper': {
                width: '100%',
                maxWidth: '100%',
                padding: 0,
              },
            }}
          >
            <Box
              sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                paddingTop: '1rem',
                paddingX: '1rem',
                paddingBottom: '1rem',
                overflow: 'auto',
              }}
            >
              {hasToolResults && <ToolResult key={toolResultsKey} toolResults={shownToolResults} open onToggle={() => setRightMenuExpanded(false)} />}
            </Box>
          </Drawer>
        ) : (
          (rightSide.sourcesPanel || rightSide.railFile) && (
            <Box
              data-testid="right-rail"
              sx={{
                gridColumn: 'rail',
                gridRow: '1 / span 2',
                alignSelf: 'start',
                width: rightPanelContentWidth,
                height: '100vh',
                display: 'flex',
                flexDirection: 'column',
                position: 'sticky',
                top: 0,
                borderLeft: '1px solid',
                borderLeftColor: 'divider',
                bgcolor: 'background.paper',
              }}
            >
              {rightSide.sourcesPanel && shownToolResults && (
                <Box sx={{ flex: rightSide.railFile ? '0 0 auto' : 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                  <ToolResult
                    key={toolResultsKey}
                    toolResults={shownToolResults}
                    open={rightSide.sourcesPanel === 'expanded'}
                    onToggle={() => setRightMenuExpanded(!rightMenuExpanded)}
                  />
                </Box>
              )}
              {rightSide.railFile && viewerTarget && (
                <Box sx={{ display: 'flex', justifyContent: 'center', pt: rightSide.sourcesPanel ? 1 : 3 }}>
                  <FileRailButton path={viewerTarget.path} onExpand={expandViewer} buttonRef={railFileButtonRef} />
                </Box>
              )}
            </Box>
          )
        )}
      </PageMain>

      {/* Modals routes ------------------------------------------------------------------------------------------------------------ */}
      <PromptEditorState.Provider
        value={{
          hasChanges,
          setHasChanges,
          cacheKey,
          setCacheKey,
        }}
      >
        <Routes>
          <Route
            path="course"
            element={<Navigate to={courseId && courseId !== 'general' ? `/${courseId}/course/${courseId}` : `/${courseId}/prompts`} replace />}
          />
          <Route
            element={
              <TemplateModal root={`/${courseId}`} open>
                <Outlet />
              </TemplateModal>
            }
          >
            <Route path={`prompts`} element={<PromptModalV2 />} />
            <Route path="course/:viewCourseId/*" element={<CourseViewRoutes />} />
            <Route path={`userrags`} element={<RagModal />} />
          </Route>
        </Routes>
      </PromptEditorState.Provider>
      {isEmbeddedMode && <ResetConfirmModal open={resetConfirmModalOpen} setOpen={setResetConfirmModalOpen} onConfirm={handleReset} />}
    </Box>
  )
}

export const ChatV2 = () => {
  // The viewer follows My files: not in embedded mode and not without OPFS. The open file is per course (or general chat).
  const isEmbeddedMode = useIsEmbedded()
  const myFilesStore = useMyFilesStore()
  const { courseId } = useParams()
  return (
    <PromptStateProvider>
      <FileViewerProvider available={!isEmbeddedMode && !!myFilesStore} chatContext={courseId ?? 'general'}>
        <ChatV2Content />
      </FileViewerProvider>
    </PromptStateProvider>
  )
}
