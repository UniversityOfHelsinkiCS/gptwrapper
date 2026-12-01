import Add from '@mui/icons-material/Add'
import ArrowBack from '@mui/icons-material/ArrowBack'
import FitScreen from '@mui/icons-material/FitScreen'
import KeyboardDoubleArrowRight from '@mui/icons-material/KeyboardDoubleArrowRight'
import Remove from '@mui/icons-material/Remove'
import { Box, Button, IconButton, LinearProgress, Paper, Tooltip, Typography } from '@mui/material'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { darkModeLinkColors, focusIndicator } from '../../theme'
import { focusIndicatorStyle } from '../../util/accessibility'
import { baseName, parentPath } from '../../util/myFiles/paths'
import type { MyFilesStore } from '../../util/myFiles/store'
import { MarkdownContent } from '../ChatV2/MarkdownContent'
import { ExperimentalChip } from '../MyFiles/ExperimentalChip'
import { MAX_VIEWER_TEXT_BYTES, viewerFileFormat, viewerFileKind } from './fileKind'
import FileTitleMenu from './FileTitleMenu'
import { useFileViewer, type ViewerTarget } from './FileViewerContext'
import { findHeading, headingInView, pdfPageOf, selectionToQuote, type AddQuoteOptions, type PendingQuote } from './selectionQuote'
import { usePdfViewer } from './usePdfViewer'
import { readingPositionKey, readReadingPosition, writeReadingPosition } from './viewerPersistence'
import { PDF_VIEWER_SCOPE_CLASS } from '../../util/pdfjs'

type Content =
  | { state: 'loading' }
  /** `path`, `size` and `lastModified` identify the file version read, for its reading position. */
  | { state: 'ready'; text: string; path: string; size: number; lastModified: number }
  | { state: 'missing' }
  | { state: 'tooLarge' }
  | { state: 'error' }
  | { state: 'unsupported' }

/** Reads the target file from the store, again whenever the path changes. PDFs are read by `usePdfViewer` instead. */
const useFileText = (store: MyFilesStore, path: string, enabled: boolean): Content => {
  const [content, setContent] = useState<Content>({ state: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setContent({ state: 'loading' })
    void (async () => {
      try {
        const entry = await store.stat(path)
        let next: Content
        if (!entry || entry.kind !== 'file') next = { state: 'missing' }
        else if (!viewerFileKind(entry)) next = { state: 'unsupported' }
        else if (entry.size > MAX_VIEWER_TEXT_BYTES) next = { state: 'tooLarge' }
        else next = { state: 'ready', text: await store.readText(path), path, size: entry.size, lastModified: entry.lastModified }
        if (!cancelled) setContent(next)
      } catch {
        if (!cancelled) setContent({ state: 'error' })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [store, path, enabled])
  return content
}

/** How long scrolling has to pause before a Markdown or text file's reading position is saved. */
const SAVE_SCROLL_DELAY_MS = 250

/** How far down (0–1) an element is scrolled. */
const scrollFraction = (element: HTMLElement) => {
  const max = element.scrollHeight - element.clientHeight
  return max > 0 ? Math.min(1, Math.max(0, element.scrollTop / max)) : 0
}

/** The selection actions: the quick actions send the quote right away with a fixed message, "Ask…" waits for a question. */
const SELECTION_ACTIONS = ['explain', 'summarize', 'translate', 'ask'] as const
type SelectionAction = (typeof SELECTION_ACTIONS)[number]

/** Keeps a click on a selection action from collapsing the selection it acts on. */
const keepSelection = (event: MouseEvent) => event.preventDefault()

/** Keys that change the selection when pressed with Shift (or select all with Ctrl / Cmd). */
const SELECTION_KEYS = new Set(['Shift', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])
const isSelectionKeyUp = (event: KeyboardEvent) =>
  (SELECTION_KEYS.has(event.key) && (event.key === 'Shift' || event.shiftKey)) || (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey))

/** Styles a button as disabled while leaving it focusable (`aria-disabled`), so keyboard and screen reader users find it. */
const disabledButtonProps = (disabled: boolean, describedBy?: string) =>
  disabled ? { 'aria-disabled': true as const, className: 'Mui-disabled', 'aria-describedby': describedBy } : {}

/** The first selection action button in `container` that is not disabled. */
const firstEnabledAction = (container: HTMLElement | null) =>
  container?.querySelector<HTMLButtonElement>('button[data-action]:not([aria-disabled="true"])') ?? null

/** About how wide the floating toolbar is with its four actions, to keep it inside the content box. */
const FLOATING_TOOLBAR_WIDTH = 360

/** Where the floating selection toolbar goes, relative to the content box: just below the end of the selection. */
const floatingPosition = (selection: Selection, content: HTMLElement): { top: number; left: number } => {
  const range = selection.getRangeAt(0)
  const rects = range.getClientRects?.()
  const end = rects && rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect?.()
  const base = content.getBoundingClientRect()
  if (!end) return { top: 0, left: 0 }
  // Kept inside the content box, which for a PDF is the visible area of its scroll container.
  return {
    top: Math.max(0, Math.min(end.bottom - base.top + 6, base.height - 48)),
    left: Math.max(0, Math.min(end.right - base.left, base.width - FLOATING_TOOLBAR_WIDTH)),
  }
}

/**
 * Tracks the selection in the file content as a quote, and where to show the floating toolbar for it (after a mouse
 * selection). The toolbar hides when the selection collapses or leaves the content, on scroll and on Escape. `pageOf`
 * gives a PDF quote its page.
 */
const useSelectionQuote = (contentRef: RefObject<HTMLElement | null>, path: string, pageOf?: (node: Node) => number | undefined) => {
  const [selected, setSelected] = useState<PendingQuote | null>(null)
  const [floating, setFloating] = useState<{ top: number; left: number } | null>(null)

  useEffect(() => {
    const onSelectionChange = () => {
      const content = contentRef.current
      const next = content ? selectionToQuote(document.getSelection(), content, path, { pageOf }) : null
      setSelected(next)
      if (!next) setFloating(null)
    }
    onSelectionChange()
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [contentRef, path, pageOf])

  const onMouseUp = useCallback(() => {
    const content = contentRef.current
    const selection = document.getSelection()
    const next = content ? selectionToQuote(selection, content, path, { pageOf }) : null
    setSelected(next)
    setFloating(next && selection && content ? floatingPosition(selection, content) : null)
  }, [contentRef, path, pageOf])

  const hideFloating = useCallback(() => setFloating(null), [])

  return { selected, floating, onMouseUp, hideFloating }
}

/**
 * A My files file shown next to the chat: Markdown rendered like chat answers (without loading images), text in a
 * wrapping monospace block, PDFs in pdf.js's viewer (with page and zoom controls in the toolbar). The whole panel is one
 * labelled, focusable region; it scrolls under a sticky toolbar, except a PDF, which scrolls in its own container.
 * `target.page` opens a PDF at that page and `target.heading` scrolls Markdown to that heading, also when the same file
 * is opened again with another one. Without them, the file opens at its remembered reading position (the PDF page or
 * how far down it was scrolled), which is saved per file version: a replaced file starts at the top.
 * With `onAddQuote`, selected text can be added to the chat as a quote ("Ask…") or sent right away with a fixed
 * message (Explain, Summarize, Translate; disabled with `quickActionsDisabled`, while a response streams), from a
 * toolbar floating next to a mouse selection (unless `floatingToolbar` is false: narrow screens and touch, which use
 * native selection) or from the viewer toolbar (the keyboard, screen reader and touch path).
 * `onMinimize` adds a minimize button to the toolbar. `onBackToChat` is given in narrow mode instead, where the viewer
 * covers the chat: it adds a "Back to chat" button and leaves room at the top right for the global menu, which floats
 * over the viewer there.
 * Opening a file (a new `target`) moves focus into the viewer, unless `focusOnOpen` is false (a file restored on load).
 * With `files` (the chat's files, two or more) the file name is a menu for switching between them (`onSwitchFile`) and
 * removing them from the chat (`onRemoveFile`).
 */
const FileViewer = ({
  store,
  target,
  onMinimize,
  focusOnOpen = true,
  files,
  onSwitchFile,
  onRemoveFile,
  onAddQuote,
  quickActionsDisabled = false,
  floatingToolbar = true,
  onBackToChat,
}: {
  store: MyFilesStore
  target: ViewerTarget
  onMinimize?: () => void
  focusOnOpen?: boolean
  files?: string[]
  onSwitchFile?: (path: string) => void
  onRemoveFile?: (path: string) => void
  onAddQuote?: (pending: PendingQuote, options?: AddQuoteOptions) => void
  quickActionsDisabled?: boolean
  floatingToolbar?: boolean
  onBackToChat?: () => void
}) => {
  const { t } = useTranslation()
  const titleId = useId()
  const pathId = useId()
  const selectHintId = useId()
  const regionRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const name = baseName(target.path)
  const kind = viewerFileFormat(target.path)
  const isPdf = kind === 'pdf'
  const { selected, floating, onMouseUp: showFloating, hideFloating } = useSelectionQuote(contentRef, target.path, isPdf ? pdfPageOf : undefined)
  const content = useFileText(store, target.path, !isPdf)
  const params = { name, interpolation: { escapeValue: false } }
  const pdfContainerRef = useRef<HTMLDivElement>(null)
  const pdfViewerRef = useRef<HTMLDivElement>(null)
  const pageLabel = useCallback((page: number) => t('fileViewer:pdfPage', { page }), [t])
  const pdf = usePdfViewer({ store, path: target.path, containerRef: pdfContainerRef, viewerRef: pdfViewerRef, pageLabel })
  const { goToPage } = pdf
  const toolbarRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const floatingRef = useRef<HTMLDivElement>(null)
  const focusInFloating = () => !!floatingRef.current?.contains(document.activeElement)

  // A target page (a quote's source) is applied whenever a target is opened.
  useEffect(() => {
    if (target.page) goToPage(target.page)
  }, [target, goToPage])

  // The shown file version's reading position key, once the target file has been read.
  let positionKey: string | null = null
  if (isPdf && pdf.status.state === 'ready' && pdf.status.path === target.path) {
    positionKey = readingPositionKey(target.path, pdf.status.size, pdf.status.lastModified)
  } else if (!isPdf && content.state === 'ready' && content.path === target.path) {
    positionKey = readingPositionKey(target.path, content.size, content.lastModified)
  }
  const positionKeyRef = useRef(positionKey)
  positionKeyRef.current = positionKey

  // A PDF without a target page opens at its remembered page, and the page is remembered as it changes.
  useEffect(() => {
    if (!isPdf || !positionKey || target.page) return
    const stored = readReadingPosition(positionKey)
    if (stored && 'page' in stored) goToPage(stored.page)
  }, [isPdf, positionKey, target, goToPage])
  useEffect(() => {
    if (isPdf && positionKeyRef.current) writeReadingPosition(positionKeyRef.current, { page: pdf.page })
  }, [isPdf, pdf.page])

  // The heading of the Markdown section in view, kept from the last time it could be measured: a hidden viewer (narrow
  // mode showing the chat, the sources in its slot) has no layout.
  const headingInViewRef = useRef<string | undefined>(undefined)
  const measureHeadingInView = useCallback(() => {
    const region = regionRef.current
    const content = contentRef.current
    if (region && content && region.clientHeight > 0 && positionKeyRef.current) {
      headingInViewRef.current = headingInView(content, region.getBoundingClientRect().top + (toolbarRef.current?.offsetHeight ?? 0))
    }
    return headingInViewRef.current
  }, [])

  // Where the user is in the file, read by the chat when a message is sent: the PDF page, the Markdown heading in view.
  const pdfPageRef = useRef<number | undefined>(undefined)
  pdfPageRef.current = isPdf && pdf.status.state === 'ready' && pdf.status.path === target.path ? pdf.page : undefined
  const setPositionReader = useFileViewer()?.setPositionReader
  useEffect(() => {
    if (!setPositionReader) return
    const path = target.path
    setPositionReader(() => {
      const page = kind === 'pdf' ? pdfPageRef.current : undefined
      const heading = kind === 'markdown' ? measureHeadingInView() : undefined
      return { path, ...(page ? { page } : {}), ...(heading ? { heading } : {}) }
    })
    return () => setPositionReader(null)
  }, [setPositionReader, target.path, kind, measureHeadingInView])

  // Markdown and text scroll to the target heading, else to the remembered position. A hidden viewer (narrow mode
  // showing the chat, the sources in its slot) has no size to scroll in, so this waits until it is shown.
  const pendingScroll = useRef<((region: HTMLElement) => void) | null>(null)
  const applyPendingScroll = useCallback(() => {
    const region = regionRef.current
    if (!region || region.clientHeight === 0 || !pendingScroll.current) return
    pendingScroll.current(region)
    pendingScroll.current = null
    measureHeadingInView()
  }, [measureHeadingInView])
  useEffect(() => {
    if (isPdf || !positionKey) return
    pendingScroll.current = (region) => {
      const heading = target.heading && contentRef.current ? findHeading(contentRef.current, target.heading) : null
      if (heading) {
        const offset = heading.getBoundingClientRect().top - region.getBoundingClientRect().top - (toolbarRef.current?.offsetHeight ?? 0)
        region.scrollTop += offset - 8
        return
      }
      const stored = readReadingPosition(positionKey)
      if (stored && 'scroll' in stored) region.scrollTop = stored.scroll * (region.scrollHeight - region.clientHeight)
    }
    applyPendingScroll()
  }, [isPdf, positionKey, target, applyPendingScroll])

  // Opening a file (or the open one at another position) moves focus to it, so keyboard and screen reader users land
  // in the viewer. A hidden viewer cannot take focus: it is focused when it is shown. A restored file leaves the focus
  // where the page puts it.
  const focusOnOpenRef = useRef(focusOnOpen)
  focusOnOpenRef.current = focusOnOpen
  const pendingFocus = useRef(false)
  const applyPendingFocus = useCallback(() => {
    const region = regionRef.current
    if (!pendingFocus.current || !region) return
    region.focus({ preventScroll: true })
    if (document.activeElement === region) pendingFocus.current = false
  }, [])
  useEffect(() => {
    pendingFocus.current = focusOnOpenRef.current
    applyPendingFocus()
  }, [target, applyPendingFocus])

  useEffect(() => {
    const region = regionRef.current
    if (!region || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      applyPendingFocus()
      applyPendingScroll()
    })
    observer.observe(region)
    return () => observer.disconnect()
  }, [applyPendingFocus, applyPendingScroll])

  const saveScrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(saveScrollTimer.current), [])
  const onRegionScroll = () => {
    if (floating && !focusInFloating()) hideFloating()
    const region = regionRef.current
    const key = positionKeyRef.current
    if (isPdf || !region || !key || region.clientHeight === 0 || pendingScroll.current) return
    const scroll = scrollFraction(region)
    clearTimeout(saveScrollTimer.current)
    saveScrollTimer.current = setTimeout(() => {
      writeReadingPosition(key, { scroll })
      measureHeadingInView()
    }, SAVE_SCROLL_DELAY_MS)
  }

  useEffect(() => {
    regionRef.current?.scrollTo?.({ top: 0 })
    headingInViewRef.current = undefined
  }, [target.path])

  const act = (action: SelectionAction) => {
    if (!selected || !onAddQuote) return
    if (action !== 'ask' && quickActionsDisabled) return
    hideFloating()
    if (action === 'ask') onAddQuote(selected)
    else onAddQuote(selected, { message: quickMessages[action], send: true, action })
  }

  const quickMessages = {
    explain: t('fileViewer:explainMessage'),
    summarize: t('fileViewer:summarizeMessage'),
    translate: t('fileViewer:translateMessage'),
  }
  const actionLabels: Record<SelectionAction, string> = {
    explain: t('fileViewer:explain'),
    summarize: t('fileViewer:summarize'),
    translate: t('fileViewer:translate'),
    ask: t('fileViewer:ask'),
  }
  const actionDisabled = (action: SelectionAction) => !selected || (action !== 'ask' && quickActionsDisabled)
  const actionProps = (action: SelectionAction) => disabledButtonProps(actionDisabled(action), selected ? undefined : selectHintId)

  // The floating toolbar is one tab stop; the arrow keys, Home and End move between its enabled actions.
  const enabledActions = SELECTION_ACTIONS.filter((action) => !actionDisabled(action))
  const [rovingAction, setRovingAction] = useState<SelectionAction>(SELECTION_ACTIONS[0])
  const currentRoving = enabledActions.includes(rovingAction) ? rovingAction : enabledActions[0]
  const onFloatingKeyDown = (event: KeyboardEvent) => {
    const count = enabledActions.length
    if (count === 0) return
    const index = Math.max(0, enabledActions.indexOf(currentRoving))
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % count
    else if (event.key === 'ArrowLeft') next = (index - 1 + count) % count
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    else return
    event.preventDefault()
    const action = enabledActions[next]
    setRovingAction(action)
    floatingRef.current?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)?.focus()
  }

  // Firefox starts Tab navigation from the selection, not from the focused viewer, and the toolbar actions come before
  // the content: Tab from a selection would leave the viewer. It goes to the first enabled selection action instead.
  // A keyboard selection (Shift + arrows and the like, caret browsing in Firefox) shows the floating toolbar too, once
  // the keys are released. Only in the content: the arrow keys also move between the toolbar actions.
  const onRegionKeyUp = (event: KeyboardEvent<HTMLElement>) => {
    if (!onAddQuote || !floatingToolbar || !isSelectionKeyUp(event)) return
    if (toolbarRef.current?.contains(event.target as Node) || floatingRef.current?.contains(event.target as Node)) return
    showFloating()
  }

  const onRegionKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && floating) {
      const restore = focusInFloating()
      hideFloating()
      if (restore) (isPdf ? pdfContainerRef.current : regionRef.current)?.focus()
      return
    }
    if (event.key !== 'Tab' || event.shiftKey || !selected || !onAddQuote) return
    if (event.target !== regionRef.current && event.target !== pdfContainerRef.current) return
    const button = (floating && firstEnabledAction(floatingRef.current)) || firstEnabledAction(actionsRef.current)
    if (!button) return
    event.preventDefault()
    button.focus()
  }

  const message = (text: string, error = false) => (
    <Typography role={error ? 'alert' : 'status'} color={error ? 'error' : 'text.secondary'} sx={{ p: 2 }} data-testid="file-viewer-message">
      {text}
    </Typography>
  )

  return (
    <Box
      component="section"
      ref={regionRef}
      aria-labelledby={titleId}
      aria-describedby={parentPath(target.path) ? pathId : undefined}
      // A PDF scrolls in its own focusable container, so the region is not a tab stop of its own then.
      tabIndex={isPdf ? -1 : 0}
      data-testid="file-viewer"
      data-path={target.path}
      onScroll={onRegionScroll}
      onKeyDown={onRegionKeyDown}
      onKeyUp={onRegionKeyUp}
      sx={{
        height: '100%',
        overflow: isPdf ? 'hidden' : 'auto',
        bgcolor: 'background.paper',
        ...(isPdf ? { display: 'flex', flexDirection: 'column' } : {}),
        ...focusIndicatorStyle({ selector: '&:focus-visible' }),
        // The sticky toolbar and the PDF pages paint over the region's inset outline: they draw its edges themselves.
        '&:focus-visible > [data-viewer-toolbar]': {
          boxShadow: `inset 3px 3px 0 ${focusIndicator}, inset -3px 0 0 ${focusIndicator}`,
        },
        '&:focus-visible [data-focus-ring]': { borderStyle: 'solid', borderWidth: '0 3px 3px 3px' },
      }}
    >
      <Box
        ref={toolbarRef}
        data-viewer-toolbar
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 1,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1,
          px: 2,
          // The global menu button is about 40px wide, 15–20px from the edge.
          pr: onBackToChat ? '72px' : 2,
          py: 1,
          bgcolor: 'background.paper',
          borderBottom: '1px solid',
          borderColor: 'divider',
        }}
      >
        {onBackToChat && (
          <Button size="small" startIcon={<ArrowBack />} onClick={onBackToChat} data-testid="file-viewer-back-to-chat" sx={{ flexShrink: 0 }}>
            {t('fileViewer:backToChat')}
          </Button>
        )}
        <FileTitleMenu
          titleId={titleId}
          path={target.path}
          files={files && onSwitchFile && onRemoveFile ? files : [target.path]}
          onSwitch={(path) => onSwitchFile?.(path)}
          onRemove={(path) => onRemoveFile?.(path)}
          pathId={pathId}
          onFocusFallback={() => regionRef.current?.focus()}
        />
        <ExperimentalChip sx={{ ml: 0, flexShrink: 0 }} />
        {/* The PDF controls get their own row, after the close button. */}
        {isPdf && pdf.status.state === 'ready' && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, order: 1, width: '100%' }}>
            <Typography
              variant="body2"
              color="text.secondary"
              aria-live="polite"
              aria-atomic
              data-testid="file-viewer-pdf-page"
              sx={{ mx: 0.5, whiteSpace: 'nowrap' }}
            >
              {t('fileViewer:pageOf', { page: pdf.page, count: pdf.status.pageCount })}
            </Typography>
            <IconButton size="small" onClick={pdf.zoomOut} aria-label={t('fileViewer:zoomOut')} data-testid="file-viewer-zoom-out">
              <Remove fontSize="small" />
            </IconButton>
            <Typography
              variant="body2"
              color="text.secondary"
              aria-live="polite"
              aria-atomic
              data-testid="file-viewer-zoom"
              sx={{ minWidth: '3.5em', textAlign: 'center' }}
            >
              {t('fileViewer:zoomPercent', { percent: Math.round(pdf.scale * 100) })}
            </Typography>
            <IconButton size="small" onClick={pdf.zoomIn} aria-label={t('fileViewer:zoomIn')} data-testid="file-viewer-zoom-in">
              <Add fontSize="small" />
            </IconButton>
            <IconButton size="small" onClick={pdf.fitWidth} aria-label={t('fileViewer:fitWidth')} data-testid="file-viewer-fit-width">
              <FitScreen fontSize="small" />
            </IconButton>
          </Box>
        )}
        {onAddQuote && (
          <Box ref={actionsRef} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, ml: 'auto' }}>
            <span id={selectHintId} hidden>
              {t('fileViewer:selectTextHint')}
            </span>
            {SELECTION_ACTIONS.map((action) => (
              <Button
                key={action}
                size="small"
                variant="outlined"
                {...actionProps(action)}
                onMouseDown={keepSelection}
                onClick={() => act(action)}
                data-action={action}
                data-testid={`file-viewer-${action}`}
                sx={{ flexShrink: 0 }}
              >
                {actionLabels[action]}
              </Button>
            ))}
          </Box>
        )}
        {onMinimize && (
          <Tooltip title={t('fileViewer:minimize')} describeChild>
            <IconButton
              onClick={onMinimize}
              aria-label={t('fileViewer:minimizeNamed', params)}
              data-testid="file-viewer-minimize"
              sx={{ ml: onAddQuote ? 0 : 'auto' }}
            >
              <KeyboardDoubleArrowRight />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Box
        ref={contentRef}
        onMouseUp={onAddQuote && floatingToolbar ? showFloating : undefined}
        sx={isPdf ? { flex: 1, minHeight: 0, position: 'relative' } : { px: 3, py: 2, position: 'relative' }}
      >
        {isPdf && (
          <>
            {/* pdf.js needs an absolutely positioned scroll container; its styles are scoped to it. */}
            <Box
              ref={pdfContainerRef}
              className={PDF_VIEWER_SCOPE_CLASS}
              role="region"
              aria-label={t('fileViewer:pdfPages')}
              tabIndex={0}
              data-testid="file-viewer-pdf"
              data-page={pdf.status.state === 'ready' ? pdf.page : undefined}
              onScroll={floating ? () => !focusInFloating() && hideFloating() : undefined}
              sx={{
                position: 'absolute',
                inset: 0,
                overflow: 'auto',
                bgcolor: 'action.hover',
                '&:focus-visible': { outline: 'none' },
                '&:focus-visible + [data-focus-ring]': { borderStyle: 'solid', borderWidth: '3px' },
              }}
            >
              <div ref={pdfViewerRef} className="pdfViewer" />
            </Box>
            {/* The focus ring of the PDF container (and of the region): the pages would paint over an outline. */}
            <Box
              data-focus-ring
              aria-hidden
              sx={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none', borderColor: focusIndicator, borderWidth: 0 }}
            />
            {pdf.status.state !== 'ready' && (
              <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, bgcolor: 'background.paper' }}>
                {pdf.status.state === 'loading' && <LinearProgress aria-label={t('common:loading')} />}
                {pdf.status.state === 'missing' && message(t('myFiles:fileMissing', params), true)}
                {pdf.status.state === 'password' && message(t('fileViewer:pdfPassword'), true)}
                {pdf.status.state === 'invalid' && message(t('fileViewer:pdfInvalid'), true)}
                {pdf.status.state === 'error' && message(t('myFiles:error'), true)}
              </Box>
            )}
          </>
        )}
        {!isPdf && content.state === 'loading' && <LinearProgress aria-label={t('common:loading')} />}
        {!isPdf && content.state === 'missing' && message(t('myFiles:fileMissing', params), true)}
        {!isPdf && content.state === 'tooLarge' && message(t('fileViewer:tooLarge'))}
        {!isPdf && content.state === 'unsupported' && message(t('fileViewer:unsupported'))}
        {!isPdf && content.state === 'error' && message(t('myFiles:error'), true)}
        {!isPdf &&
          content.state === 'ready' &&
          (kind === 'markdown' ? (
            <Box data-testid="file-viewer-markdown" sx={(theme) => ({ wordBreak: 'break-word', ...theme.applyStyles('dark', darkModeLinkColors) })}>
              <MarkdownContent text={content.text} source="file" />
            </Box>
          ) : (
            <Box
              component="pre"
              data-testid="file-viewer-text"
              sx={{ m: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'monospace', fontSize: '0.9rem' }}
            >
              {content.text}
            </Box>
          ))}
        {/* Inside the region, not portalled to the body, so it stays in the landmark. */}
        {onAddQuote && floatingToolbar && floating && selected && (
          <Paper
            ref={floatingRef}
            role="toolbar"
            aria-label={t('fileViewer:selectionActions')}
            onKeyDown={onFloatingKeyDown}
            elevation={4}
            data-testid="file-viewer-selection-toolbar"
            sx={{
              position: 'absolute',
              top: floating.top,
              left: floating.left,
              zIndex: 2,
              p: 0.5,
              display: 'flex',
              flexWrap: 'wrap',
              maxWidth: '100%',
              userSelect: 'none',
            }}
          >
            {SELECTION_ACTIONS.map((action) => (
              <Button
                key={action}
                size="small"
                {...actionProps(action)}
                tabIndex={action === currentRoving ? 0 : -1}
                onMouseDown={keepSelection}
                onClick={() => act(action)}
                onFocus={() => !actionDisabled(action) && setRovingAction(action)}
                data-action={action}
                data-testid={`file-viewer-selection-${action}`}
              >
                {actionLabels[action]}
              </Button>
            ))}
          </Paper>
        )}
      </Box>
    </Box>
  )
}

export default FileViewer
