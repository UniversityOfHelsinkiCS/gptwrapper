import { cleanup, renderHook } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../common/accessibility/SnackbarAnnouncer', () => ({ announceToScreenReader: vi.fn() }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import { MAX_ATTACHED_FILES, MAX_ATTACHED_FOLDERS } from '../../../shared/fileTools'
import en from '../../locales/en.json'
import { trackFeatureEvent } from '../../util/featureEvents'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import type { FileViewerControls, ViewerTarget } from '../FileViewer/FileViewerContext'
import { attachmentFor, attachmentsFor, useAttachOpenedFolder, type ChatAttachments } from './attachOpenedFolder'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => {
  vi.mocked(announceToScreenReader).mockClear()
  vi.mocked(trackFeatureEvent).mockClear()
})
afterEach(cleanup)

const fullList = Array.from({ length: MAX_ATTACHED_FOLDERS }, (_, i) => `Folder ${i}`)
const fullFiles = Array.from({ length: MAX_ATTACHED_FILES }, (_, i) => `Files/file ${i}.md`)
const only = (folders: string[], files: string[] = []): ChatAttachments => ({ folders, files })

describe('attachmentFor', () => {
  test('is the top-level folder of a file in a folder', () => {
    expect(attachmentFor('Course notes/lecture.md', only([]))).toEqual({ kind: 'folder', path: 'Course notes' })
    expect(attachmentFor('Course notes/week1/lecture.md', only(['Thesis']))).toEqual({ kind: 'folder', path: 'Course notes' })
  })

  test('is the file itself in Files, where single unrelated files go', () => {
    expect(attachmentFor('Files/slides.pdf', only([]))).toEqual({ kind: 'file', path: 'Files/slides.pdf' })
    expect(attachmentFor('Files/slides.pdf', only([], ['Files/slides.pdf']))).toBeNull()
    // Already in the chat with its folder
    expect(attachmentFor('Files/slides.pdf', only(['Files']))).toBeNull()
    expect(attachmentFor('Files/slides.pdf', only([], fullFiles))).toBeNull()
  })

  test('is none for a file at the root', () => {
    expect(attachmentFor('loose.md', only([]))).toBeNull()
  })

  test('is none in the folders the agent always sees', () => {
    expect(attachmentFor('Outputs/plan.md', only([]))).toBeNull()
    expect(attachmentFor('Agent notes/learner-profile.md', only([]))).toBeNull()
    expect(attachmentFor('outputs/plan.md', only([]))).toBeNull()
  })

  test('is none when the folder is attached already', () => {
    expect(attachmentFor('Course notes/lecture.md', only(['Course notes']))).toBeNull()
  })

  test('is none when the folder list is full', () => {
    expect(attachmentFor('Course notes/lecture.md', only(fullList))).toBeNull()
    expect(attachmentFor('Course notes/lecture.md', only(fullList.slice(1)))).toEqual({ kind: 'folder', path: 'Course notes' })
  })
})

describe('attachmentsFor', () => {
  test('gives each new folder or file once, in order', () => {
    expect(attachmentsFor(['Thesis/draft.md', 'Course notes/a.md', 'Course notes/week1/b.md', 'Files/x.pdf', 'Files/x.pdf'], only(['Thesis']))).toEqual([
      { kind: 'folder', path: 'Course notes' },
      { kind: 'file', path: 'Files/x.pdf' },
    ])
  })

  test('skips files that need nothing', () => {
    expect(attachmentsFor(['loose.md', 'Outputs/plan.md', 'Agent notes/learner-profile.md'], only([]))).toEqual([])
  })

  test('stops at the limit', () => {
    expect(attachmentsFor(['A/x.md', 'B/y.md'], only(fullList.slice(1)))).toEqual([{ kind: 'folder', path: 'A' }])
  })
})

const viewerWith = (target: ViewerTarget | null, focusOnOpen: boolean) => ({ target, focusOnOpen }) as FileViewerControls

const wrapper = ({ children }: { children: ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>

const renderAttach = (viewer: FileViewerControls | null, folders: string[] = []) => {
  const setAttachedFolders = vi.fn()
  const hook = renderHook(
    ({ viewer, attached }: { viewer: FileViewerControls | null; attached: ChatAttachments }) => useAttachOpenedFolder(viewer, attached, setAttachedFolders),
    { wrapper, initialProps: { viewer, attached: only(folders) } },
  )
  return { ...hook, setAttachedFolders }
}

describe('useAttachOpenedFolder', () => {
  test('attaches the folder of a file the user opens and announces it', () => {
    const { setAttachedFolders } = renderAttach(viewerWith({ path: 'Course notes/lecture.md' }, true), ['Thesis'])
    expect(setAttachedFolders).toHaveBeenCalledWith(only(['Thesis', 'Course notes']))
    expect(announceToScreenReader).toHaveBeenCalledWith('Folder Course notes attached to the chat')
    // The automatic attach is not the user attaching a folder
    expect(trackFeatureEvent).not.toHaveBeenCalled()
  })

  test('attaches only the file itself when it is in Files', () => {
    const { setAttachedFolders } = renderAttach(viewerWith({ path: 'Files/slides.pdf' }, true), ['Thesis'])
    expect(setAttachedFolders).toHaveBeenCalledWith(only(['Thesis'], ['Files/slides.pdf']))
    expect(announceToScreenReader).toHaveBeenCalledWith('File slides.pdf attached to the chat')
  })

  test('does nothing for a file restored on load', () => {
    const { setAttachedFolders } = renderAttach(viewerWith({ path: 'Course notes/lecture.md' }, false))
    expect(setAttachedFolders).not.toHaveBeenCalled()
    expect(announceToScreenReader).not.toHaveBeenCalled()
  })

  test('does nothing, and announces nothing, when there is no folder to attach', () => {
    const { setAttachedFolders } = renderAttach(viewerWith({ path: 'Outputs/plan.md' }, true))
    expect(setAttachedFolders).not.toHaveBeenCalled()
    expect(announceToScreenReader).not.toHaveBeenCalled()
  })

  test('does nothing without the viewer', () => {
    const { setAttachedFolders } = renderAttach(null)
    expect(setAttachedFolders).not.toHaveBeenCalled()
  })

  test('handles each open once: a folder detached later is not attached again until a file is opened again', () => {
    const target = { path: 'Course notes/lecture.md' }
    const { setAttachedFolders, rerender } = renderAttach(viewerWith(target, true))
    expect(setAttachedFolders).toHaveBeenCalledTimes(1)

    // Detached with the chip: the same open re-renders, nothing happens
    rerender({ viewer: viewerWith(target, true), attached: only([]) })
    expect(setAttachedFolders).toHaveBeenCalledTimes(1)

    // Opening it again (a new target) attaches it again
    rerender({ viewer: viewerWith({ path: 'Course notes/lecture.md', page: 2 }, true), attached: only([]) })
    expect(setAttachedFolders).toHaveBeenCalledTimes(2)
    expect(setAttachedFolders).toHaveBeenLastCalledWith(only(['Course notes']))
  })
})
