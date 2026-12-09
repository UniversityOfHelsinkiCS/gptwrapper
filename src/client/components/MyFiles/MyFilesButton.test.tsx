import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import en from '../../locales/en.json'
import type { User } from '../../types'
import { createMemoryStore } from '../../util/myFiles/memoryStore'
import type { MyFilesStore } from '../../util/myFiles/store'
import { trackFeatureEvent } from '../../util/featureEvents'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import { FileViewerProvider, useFileViewer } from '../FileViewer/FileViewerContext'
import MyFilesButton from './MyFilesButton'
import { MyFilesStoreProvider } from './MyFilesStoreContext'

let embedded = false
vi.mock('../../contexts/EmbeddedContext', () => ({ useIsEmbedded: () => embedded }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/accessibility/SnackbarAnnouncer', () => ({ announceToScreenReader: vi.fn() }))

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => {
  embedded = false
  vi.mocked(trackFeatureEvent).mockClear()
  vi.mocked(announceToScreenReader).mockClear()
})
afterEach(cleanup)

const admin = { id: 'admin', isAdmin: true } as User
const student = { id: 'student', isAdmin: false } as User

const renderButton = (user: User, store: MyFilesStore = createMemoryStore()) =>
  render(
    <I18nextProvider i18n={i18n}>
      <MyFilesStoreProvider store={store}>
        <MyFilesButton user={user} />
      </MyFilesStoreProvider>
    </I18nextProvider>,
  )

const folderFile = (relativePath: string, content: string, lastModified: number) => {
  const file = new File([content], relativePath.split('/').at(-1) ?? relativePath, { lastModified })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
  return file
}

const pick = async (testId: string, files: File[]) => {
  const input = screen.getByTestId(testId) as HTMLInputElement
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => {
    fireEvent.change(input)
  })
}

const openDialog = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'My files Experimental' }))
  return screen.findByRole('dialog')
}

describe('MyFilesButton', () => {
  test('is shown to students too, tagged as experimental', () => {
    renderButton(student)
    expect(screen.getByRole('button', { name: 'My files Experimental' })).toBeTruthy()
  })

  test('is hidden in embedded mode', () => {
    embedded = true
    renderButton(admin)
    expect(screen.queryByRole('button', { name: /^My files/ })).toBeNull()
  })

  test('lists the reserved folders, adds a folder, skips unchanged files and marks changed ones as updated', async () => {
    const store = createMemoryStore()
    renderButton(admin, store)
    const dialog = await openDialog()

    await waitFor(() => expect(within(dialog).getByText('Outputs')).toBeTruthy())
    expect(within(dialog).getByText('Agent notes')).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Sync folder Outputs' })).toBeNull()

    await pick('my-files-input-folder', [folderFile('Course/a.md', 'aaa', 1000), folderFile('Course/b.md', 'bbb', 1000)])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 2, updated: 0, unchanged: 0.'))
    expect(await store.readText('Course/a.md')).toBe('aaa')

    await pick('my-files-input-folder', [folderFile('Course/a.md', 'aaa', 1000), folderFile('Course/b.md', 'bbbb', 2000)])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 0, updated: 1, unchanged: 1.'))

    const toggle = within(dialog).getByRole('button', { name: /^Course/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const updatedRow = within(dialog).getByText('b.md').closest('tr')
    expect(updatedRow?.getAttribute('data-status')).toBe('updated')
    expect(within(dialog).getByText('a.md').closest('tr')?.getAttribute('data-status')).toBeNull()
  })

  test("shows the student's files and the assistant's folders in separate sections", async () => {
    const store = createMemoryStore()
    await store.write('Thesis/draft.md', 'x')
    await store.write('Agent notes/profile.md', 'x')
    renderButton(admin, store)
    const dialog = await openDialog()

    await pick('my-files-input-files', [new File(['s'], 'single.md')])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 1'))

    const own = within(dialog).getByTestId('my-files-added-folders')
    const assistant = within(dialog).getByTestId('my-files-assistant-folders')
    const folderNames = (section: HTMLElement) =>
      within(section)
        .getAllByTestId('my-files-folder')
        .map((item) => item.getAttribute('data-folder'))
    expect(folderNames(own)).toEqual(['Thesis', 'Files'])
    expect(folderNames(assistant)).toEqual(['Outputs', 'Agent notes'])
    expect(within(own).getByRole('button', { name: /^Files.*Single files you add · 1 file/ })).toBeTruthy()
    expect(
      within(own)
        .getAllByRole('button', { name: /^Sync folder/ })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Sync folder Thesis'])
    expect(within(assistant).queryByRole('button', { name: /^Sync folder/ })).toBeNull()
    expect(within(assistant).getByText('No files')).toBeTruthy()
    expect(within(assistant).getByText('1 note')).toBeTruthy()
  })

  test('shows subfolders as their own openable folders', async () => {
    const store = createMemoryStore()
    await store.write('Course/syllabus.md', 'x')
    await store.write('Course/week1/lecture.md', 'xx')
    await store.write('Course/week1/extra/slides.md', 'xxx')
    renderButton(admin, store)
    const dialog = await openDialog()

    const course = await within(dialog).findByRole('button', { name: /^Course/ })
    expect(course.textContent).toContain('3 files')
    fireEvent.click(course)
    expect(within(dialog).getByText('syllabus.md')).toBeTruthy()
    expect(within(dialog).queryByText('lecture.md')).toBeNull()

    const week1 = within(dialog).getByRole('button', { name: /^week1/ })
    expect(week1.textContent).toContain('2 files')
    expect(week1.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(week1)
    expect(week1.getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).getByText('lecture.md').closest('tr')?.getAttribute('data-path')).toBe('Course/week1/lecture.md')
    expect(within(dialog).queryByText('slides.md')).toBeNull()

    fireEvent.click(within(dialog).getByRole('button', { name: /^extra/ }))
    expect(within(dialog).getByText('slides.md')).toBeTruthy()
  })

  test('refuses uploads into reserved folders', async () => {
    const store = createMemoryStore()
    renderButton(admin, store)
    await openDialog()
    await waitFor(() => expect(screen.getByText('Outputs')).toBeTruthy())

    await pick('my-files-input-folder', [folderFile('Outputs/x.md', 'x', 1000)])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('Not copied: 1'))
    expect(await store.stat('Outputs/x.md')).toBeNull()
  })

  test('deletes a file after confirmation', async () => {
    const store = createMemoryStore()
    await store.write('Course/a.md', 'a')
    await store.write('Course/b.md', 'b')
    renderButton(admin, store)
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Course/ }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete a.md' }))
    const confirm = await screen.findByRole('dialog', { name: 'Delete a.md?' })
    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    })

    await waitFor(() => expect(within(dialog).queryByText('a.md')).toBeNull())
    expect(await store.stat('Course/a.md')).toBeNull()
    expect(await store.stat('Course/b.md')).not.toBeNull()
    expect(announceToScreenReader).toHaveBeenCalledWith('File a.md deleted.')
    expect(screen.getByTestId('my-files-notice').textContent).toBe('File a.md deleted.')
    // Shown, but not in the live region as well: it would be read twice.
    expect(screen.getByTestId('my-files-status').textContent).not.toContain('deleted')
    // The next file, so that the user can go on deleting.
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Delete b.md' })))
  })

  test('moves the focus to the folder when its last file is deleted', async () => {
    const store = createMemoryStore()
    await store.write('Course/a.md', 'a')
    renderButton(admin, store)
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Course/ }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete a.md' }))
    await act(async () => {
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete a.md?' })).getByRole('button', { name: 'Delete' }))
    })

    // The emptied folder has nothing to open, so its row is no button: its delete button is focused instead.
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Delete folder Course' })))
  })

  test('deletes a subfolder with its files, and offers no delete or rename for the reserved folders', async () => {
    const store = createMemoryStore()
    await store.write('Course/a.md', 'a')
    await store.write('Course/week1/b.md', 'b')
    await store.write('Course/week1/c.md', 'c')
    renderButton(admin, store)
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Course/ }))

    expect(within(dialog).queryByRole('button', { name: 'Delete folder Outputs' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Rename folder Agent notes' })).toBeNull()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete folder week1' }))
    const confirm = await screen.findByRole('dialog', { name: 'Delete folder week1?' })
    expect(confirm.textContent).toContain('the 2 files in it')
    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    })

    await waitFor(() => expect(within(dialog).queryByRole('button', { name: /^week1/ })).toBeNull())
    expect((await store.list('Course', { recursive: true })).map((entry) => entry.path)).toEqual(['Course/a.md'])
    expect(announceToScreenReader).toHaveBeenCalledWith('Folder week1 deleted.')
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: /^Course/ })))
  })

  test('renames a folder, refusing a name that is taken or reserved', async () => {
    const store = createMemoryStore()
    await store.write('Course/a.md', 'a')
    await store.write('Other/b.md', 'b')
    renderButton(admin, store)
    const dialog = await openDialog()

    fireEvent.click(await within(dialog).findByRole('button', { name: 'Rename folder Course' }))
    const renameDialog = await screen.findByRole('dialog', { name: 'Rename folder Course' })
    const input = within(renameDialog).getByRole('textbox', { name: 'New name' })
    const rename = within(renameDialog).getByRole('button', { name: 'Rename' })

    fireEvent.change(input, { target: { value: 'Other' } })
    expect(renameDialog.textContent).toContain('A file or folder named Other already exists.')
    expect(rename.hasAttribute('disabled')).toBe(true)
    fireEvent.change(input, { target: { value: 'outputs' } })
    expect(renameDialog.textContent).toContain('reserved')
    fireEvent.change(input, { target: { value: 'a/b' } })
    expect(renameDialog.textContent).toContain('cannot contain')

    fireEvent.change(input, { target: { value: ' Course 2024 ' } })
    await act(async () => {
      fireEvent.click(rename)
    })

    await waitFor(() => expect(within(dialog).getByRole('button', { name: /^Course 2024/ })).toBeTruthy())
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Rename folder Course 2024' })))
    expect((await store.list('', { recursive: true })).map((entry) => entry.path)).toContain('Course 2024/a.md')
    expect(await store.stat('Course')).toBeNull()
  })

  test('clears everything after confirmation and recreates the reserved folders', async () => {
    const store = createMemoryStore()
    await store.write('Course/a.md', 'a')
    renderButton(admin, store)
    const dialog = await openDialog()
    await waitFor(() => expect(within(dialog).getByText('Course')).toBeTruthy())

    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear my files' }))
    const confirm = await screen.findByRole('dialog', { name: 'Clear my files?' })
    expect(confirm.textContent).toContain('1 file you added (1 B)')
    expect(confirm.textContent).not.toContain('the files and notes the assistant has made')
    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete all' }))
    })

    await waitFor(() => expect(screen.queryByText('Course')).toBeNull())
    expect((await store.list()).map((entry) => entry.path)).toEqual(['Agent notes', 'Outputs'])
    expect(announceToScreenReader).toHaveBeenCalledWith('My files cleared.')
    // The clear button is disabled now.
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Add files' })))
  })

  test('sends one upload event per picked selection, with the shared extension or mixed', async () => {
    renderButton(admin)
    await openDialog()
    await pick('my-files-input-folder', [folderFile('Course/a.md', 'a', 1000), folderFile('Course/b.MD', 'b', 1000)])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 2'))
    await pick('my-files-input-files', [new File(['x'], 'slides.pdf'), new File(['y'], 'notes.md')])
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 2'))
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([
      [{ feature: 'my_files', action: 'upload', fileCount: 2, fileType: 'md' }],
      [{ feature: 'my_files', action: 'upload', fileCount: 2, fileType: 'mixed' }],
    ])
  })

  test('sends an upload event for dropped files', async () => {
    renderButton(admin)
    await openDialog()
    const files = [new File(['x'], 'a.txt'), new File(['y'], 'b.txt'), new File(['z'], 'c.txt')]
    await act(async () => {
      fireEvent.drop(screen.getByTestId('my-files-drop-zone'), { dataTransfer: { items: [], files } })
    })
    await waitFor(() => expect(screen.getByTestId('my-files-status').textContent).toContain('New: 3'))
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'my_files', action: 'upload', fileCount: 3, fileType: 'txt' }]])
  })

  test('opening a file in the viewer sends a viewer open from My files', async () => {
    const store = createMemoryStore()
    await store.write('Course/notes.md', 'x')
    const ViewerTarget = () => <output data-testid="viewer-target">{useFileViewer()?.target?.path ?? ''}</output>
    render(
      <I18nextProvider i18n={i18n}>
        <MyFilesStoreProvider store={store}>
          <FileViewerProvider available>
            <MyFilesButton user={admin} />
            <ViewerTarget />
          </FileViewerProvider>
        </MyFilesStoreProvider>
      </I18nextProvider>,
    )
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Course/ }))
    fireEvent.click(within(dialog).getByTestId('my-files-open'))
    expect(screen.getByTestId('viewer-target').textContent).toBe('Course/notes.md')
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'viewer', action: 'open', fileType: 'md', source: 'my_files' }]])
    expect(announceToScreenReader).toHaveBeenCalledWith('notes.md opened in the file viewer.')
  })
})
