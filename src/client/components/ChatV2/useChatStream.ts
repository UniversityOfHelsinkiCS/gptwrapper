import { useRef, useState } from 'react'
import type { MessageGenerationInfo } from '../../../shared/chat'
import type { AssistantMessageV2, AssistantPart, ChatEvent } from '../../../shared/agentChat'
import { applyEvent, finishParts, partsToContinue } from './applyEvent'

/**
 * - `conversation_cleared`: embedded mode's New conversation, the partial answer is dropped
 * - `conversation_switched`: another conversation was opened (`detachStream`), the partial answer is kept for the conversation it belongs to
 */
export type StreamAbortReason = 'timeout_error' | 'user_aborted' | 'conversation_cleared' | 'conversation_switched' | 'error'
export class TypedAbortController<Reason extends string> {
  private inner = new AbortController()
  signal: AbortSignal

  constructor() {
    this.signal = this.inner.signal
  }

  abort(reason: Reason) {
    this.inner.abort(reason)
  }
}

/** Anything that can abort the current run with a reason, such as a `ChatTransport`. */
export type StreamAbortHandle = {
  readonly signal: AbortSignal
  abort(reason: StreamAbortReason): void
}

const NO_PARTS: AssistantPart[] = []

export type StreamCompletion = {
  message: AssistantMessageV2
  /** The stream was detached (another conversation was opened): save the message, but leave the open conversation's UI alone. */
  detached?: true
}

export const useChatStream = ({
  onComplete,
  onError,
  onText,
}: {
  onComplete: (completion: StreamCompletion) => void
  onError: (error: unknown) => void
  onText: () => void
}) => {
  const [streamingParts, setStreamingParts] = useState<AssistantPart[]>(NO_PARTS)
  const [generationInfo, setGenerationInfo] = useState<MessageGenerationInfo | undefined>()
  const [isStreaming, setIsStreaming] = useState(false)
  const [hasPotentialError, setHasPotentialError] = useState(false)

  const errorTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  const streamControllerRef = useRef<StreamAbortHandle>(null)
  // Runs detached by `detachStream`. A WeakSet, so that a run is never mistaken for another one.
  const detachedRef = useRef(new WeakSet<StreamAbortHandle>())

  const isDetached = (controller: StreamAbortHandle | null) => !!controller && detachedRef.current.has(controller)

  /**
   * Aborts the current run because another conversation is opened, and clears the streaming state right away, so
   * that the newly opened conversation does not show it and can start its own run. The detached run still finishes
   * its answer (`finishParts`) and hands it to `onComplete` with `detached: true`; nothing else it does after this
   * touches the shared state (streaming parts, timers, `streamControllerRef`).
   */
  const detachStream = () => {
    const controller = streamControllerRef.current
    if (controller) {
      detachedRef.current.add(controller)
      controller.abort('conversation_switched')
      streamControllerRef.current = null
    }
    if (errorTimeoutRef.current) {
      clearTimeout(errorTimeoutRef.current)
      errorTimeoutRef.current = null
    }
    setHasPotentialError(false)
    setStreamingParts(NO_PARTS)
    setIsStreaming(false)
    setGenerationInfo(undefined)
  }

  /**
   * `continueFrom` is the failed answer whose run this stream continues, when the server confirms it (`resumed`).
   * `controller` is the run's abort handle (the transport); it defaults to `streamControllerRef.current`.
   */
  const processStream = async (
    events: AsyncIterable<ChatEvent>,
    baseGenerationInfo: MessageGenerationInfo,
    continueFrom?: AssistantPart[],
    controller: StreamAbortHandle | null = streamControllerRef.current,
  ) => {
    let parts: AssistantPart[] = NO_PARTS
    let error = ''
    let resumeId: string | undefined
    // The stream usually breaks right after an error event, which must not report the same failure again
    let errorReported = false
    const detached = () => isDetached(controller)
    if (!detached()) setGenerationInfo(baseGenerationInfo)

    const message = (messageError: string | undefined): AssistantMessageV2 => ({
      role: 'assistant',
      // A model that only reasoned (aborted, or failed before answering) still gets its thinking time.
      parts: finishParts(parts, Date.now()),
      error: messageError,
      ...(messageError && resumeId ? { resumeId } : {}),
      generationInfo: baseGenerationInfo,
    })

    const completeDetached = () => {
      if (parts.length > 0 || error) onComplete({ message: message(error || undefined), detached: true })
    }

    try {
      for await (const event of events) {
        handleEvent(event)
      }

      if (detached()) completeDetached()
      else onComplete({ message: message(error.length > 0 ? error : undefined) })
    } catch (err: unknown) {
      if (detached()) {
        completeDetached()
        return
      }
      const signal = (controller ?? streamControllerRef.current)?.signal
      if (signal?.aborted) {
        const reason = signal.reason as StreamAbortReason | undefined

        switch (reason) {
          case 'timeout_error':
            onComplete({ message: message('timeout_error') })
            return

          case 'user_aborted':
            onComplete({ message: message(error.length > 0 ? error : undefined) })
            return

          case 'conversation_cleared':
            setStreamingParts(NO_PARTS)
            return
        }
      } else {
        error += '\nResponse stream was interrupted'
      }
      if (!errorReported) onError(err)
      if (parts.length > 0) {
        onComplete({ message: message(error.length > 0 ? error : undefined) })
      }
    } finally {
      // A detached run's shared state was cleared by `detachStream`, and may belong to the next run by now.
      if (!detached()) finish()
    }

    function finish() {
      // A pending error timeout would otherwise abort the next stream's controller
      if (errorTimeoutRef.current) {
        clearTimeout(errorTimeoutRef.current)
        errorTimeoutRef.current = null
      }
      streamControllerRef.current = null
      setStreamingParts(NO_PARTS)
      setIsStreaming(false)
      setGenerationInfo(undefined)
    }

    function handleEvent(event: ChatEvent) {
      if (detached()) {
        // Still collected for the conversation the run belongs to, but never shown in the open one.
        if (event.type === 'resumed') parts = continueFrom ? partsToContinue(continueFrom, event.pendingCallIds) : NO_PARTS
        else if (event.type === 'error') {
          error += event.error
          resumeId = event.resumeId
        } else parts = applyEvent(parts, event)
        return
      }
      onText()

      // Successfully received something, so clear any existing error timeout
      if (errorTimeoutRef.current) {
        clearTimeout(errorTimeoutRef.current)
        errorTimeoutRef.current = null
        setHasPotentialError(false)
      }

      if (event.type === 'resumed') {
        parts = continueFrom ? partsToContinue(continueFrom, event.pendingCallIds) : NO_PARTS
        setStreamingParts(parts)
        return
      }

      if (event.type === 'error') {
        error += event.error
        resumeId = event.resumeId

        errorReported = true
        onError({ error: event.error })

        errorTimeoutRef.current = setTimeout(() => {
          console.error('Error timeout:', event)
          streamControllerRef.current?.abort('error')
        }, 3000)
        setHasPotentialError(true)
        return
      }

      const next = applyEvent(parts, event)
      if (next !== parts) {
        parts = next
        setStreamingParts(next)
      }
    }
  }

  return {
    processStream,
    streamingParts,
    generationInfo,
    isStreaming,
    setIsStreaming,
    streamControllerRef,
    detachStream,
    isDetached,
    hasPotentialError,
  }
}
