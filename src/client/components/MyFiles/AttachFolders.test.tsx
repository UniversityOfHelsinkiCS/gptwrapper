import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { useState } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
import en from '../../locales/en.json'
import { createMemoryStore } from '../../util/myFiles/memoryStore'
import type { MyFilesStore } from '../../util/myFiles/store'
import { trackFeatureEvent } from '../../util/featureEvents'
import { AttachFolders, parseStoredFiles, parseStoredFolders } from './AttachFolders'
import type { ChatAttachments } from './attachOpenedFolder'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
afterEach(() => {
  cleanup()
  vi.mocked(trackFeatureEvent).mockClear()
})

const Harness = ({ store, initial, onUpload }: { store: MyFilesStore; initial: ChatAttachments; onUpload: () => void }) => {
  const [attached, setAttached] = useState(initial)
  return <AttachFolders store={store} attached={attached} onChange={setAttached} onUploadFromComputer={onUpload} />
}

const renderAttach = (store: MyFilesStore, folders: string[] = [], files: string[] = [], onUpload: () => void = () => {}) =>
  render(
    <I18nextProvider i18n={i18n}>
      <Harness store={store} initial={{ folders, files }} onUpload={onUpload} />
    </I18nextProvider>,
  )

const storeWithFolders = async () => {
  const store = createMemoryStore()
  await store.write('Thesis/draft.md', 'x')
  await store.write('Course notes/a.md', 'x')
  await store.write('loose.md', 'x')
  await store.mkdir('Outputs')
  await store.mkdir('Agent notes')
  return store
}

/** Opens the attach menu and from it the My files picker. */
const openPicker = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Attach file' }))
  fireEvent.click(await screen.findByTestId('attach-from-my-files-option'))
  return screen.findByRole('dialog', { name: 'Attach from My files' })
}

const checkbox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })

describe('AttachFolders, attach menu', () => {
  test('has two actions: upload for this message, or pick from My files for the conversation', async () => {
    renderAttach(await storeWithFolders())
    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Upload from computerTo this message', 'From My files…To the whole conversation'])
  })

  test('uploads from the computer and closes the menu', async () => {
    const onUpload = vi.fn()
    renderAttach(await storeWithFolders(), [], [], onUpload)
    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }))
    fireEvent.click(await screen.findByTestId('upload-from-computer-option'))
    expect(onUpload).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})

describe('AttachFolders, My files picker', () => {
  test('lists the own folders of My files and attaches one', async () => {
    renderAttach(await storeWithFolders())
    await openPicker()
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('data-folder'))).toEqual(['Course notes', 'Thesis'])
    expect(checkbox('Course notes').checked).toBe(false)

    fireEvent.click(checkbox('Course notes'))
    expect(checkbox('Course notes').checked).toBe(true)
    // The open picker hides the rest of the page from the accessibility tree
    expect(screen.getByRole('button', { name: 'Attached folder Course notes, press Delete to detach', hidden: true })).toBeTruthy()
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'my_files', action: 'attach_folder' }]])
  })

  test('detaching from the picker sends no event', async () => {
    renderAttach(await storeWithFolders(), ['Thesis'])
    await openPicker()
    expect(checkbox('Thesis').checked).toBe(true)
    fireEvent.click(checkbox('Thesis'))
    expect(checkbox('Thesis').checked).toBe(false)
    expect(trackFeatureEvent).not.toHaveBeenCalled()
  })

  test('detaches a folder from its chip, also one no longer in My files', async () => {
    renderAttach(await storeWithFolders(), ['Removed', 'Thesis'])
    const chip = screen.getByRole('button', { name: 'Attached folder Removed, press Delete to detach' })
    fireEvent.keyUp(chip, { key: 'Delete' })
    expect(screen.queryByTestId('attached-folder')?.getAttribute('data-folder')).toBe('Thesis')
    expect(trackFeatureEvent).not.toHaveBeenCalled()
  })

  test('says when there are no folders to attach', async () => {
    renderAttach(createMemoryStore())
    const picker = await openPicker()
    expect(picker.textContent).toContain('Add folders in My files first.')
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })

  test('filters folders by the search', async () => {
    renderAttach(await storeWithFolders())
    await openPicker()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'thes' } })
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('data-folder'))).toEqual(['Thesis'])
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'nothing' } })
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getByText('No matches.')).toBeTruthy()
  })

  test('closes from Done', async () => {
    renderAttach(await storeWithFolders())
    await openPicker()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

const storeWithFiles = async () => {
  const store = createMemoryStore()
  await store.write('Thesis/draft.md', 'x')
  await store.write('Files/b.pdf', 'x')
  await store.write('Files/a.md', 'x')
  return store
}

const expandFiles = () => {
  const expand = screen.getByRole('button', { name: 'Show files in Files' })
  expect(expand.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(expand)
  expect(expand.getAttribute('aria-expanded')).toBe('true')
}

describe('AttachFolders, single files of Files', () => {
  test('clicking the name of Files shows its files without checking it', async () => {
    renderAttach(await storeWithFiles())
    await openPicker()
    const name = screen.getByRole('button', { name: 'Show files in Files' })
    expect(name.textContent).toBe('Files')
    fireEvent.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('true')
    expect(checkbox('Files').checked).toBe(false)
    expect(checkbox('a.md')).toBeTruthy()
    fireEvent.click(name)
    expect(screen.queryByRole('checkbox', { name: 'a.md' })).toBeNull()
    expect(trackFeatureEvent).not.toHaveBeenCalled()
  })

  test('Files is last and expands to its single files', async () => {
    renderAttach(await storeWithFiles())
    await openPicker()
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('data-folder'))).toEqual(['Thesis', 'Files'])
    expandFiles()
    const group = screen.getByRole('group', { name: 'Files' })
    expect(Array.from(group.querySelectorAll('input')).map((box) => box.getAttribute('data-file'))).toEqual(['Files/a.md', 'Files/b.pdf'])
  })

  test('attaches a single file, shown with its own chip, and Files is then partly checked', async () => {
    renderAttach(await storeWithFiles())
    await openPicker()
    expandFiles()
    fireEvent.click(checkbox('b.pdf'))
    expect(checkbox('b.pdf').checked).toBe(true)
    expect(checkbox('Files').getAttribute('data-indeterminate')).toBe('true')
    expect(screen.getByRole('button', { name: 'Attached file b.pdf, press Delete to detach', hidden: true })).toBeTruthy()
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'my_files', action: 'attach_file' }]])
  })

  test('opens with the files shown when some are attached', async () => {
    renderAttach(await storeWithFiles(), [], ['Files/a.md'])
    await openPicker()
    expect(checkbox('a.md').checked).toBe(true)
  })

  test('attaching the whole folder replaces its single files, which are then checked and disabled', async () => {
    renderAttach(await storeWithFiles(), [], ['Files/a.md'])
    await openPicker()
    fireEvent.click(checkbox('Files'))
    expect(checkbox('Files').checked).toBe(true)
    for (const name of ['a.md', 'b.pdf']) {
      expect(checkbox(name).checked).toBe(true)
      expect(checkbox(name).disabled).toBe(true)
    }
    expect(screen.queryAllByTestId('attached-file')).toHaveLength(0)
    expect(screen.getAllByTestId('attached-folder').map((chip) => chip.getAttribute('data-folder'))).toEqual(['Files'])
  })

  test('the search finds single files and shows Files with them', async () => {
    renderAttach(await storeWithFiles())
    await openPicker()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'pdf' } })
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('data-folder') ?? box.getAttribute('data-file'))).toEqual(['Files', 'Files/b.pdf'])
  })

  test('detaches a file from its chip', async () => {
    renderAttach(await storeWithFiles(), [], ['Files/a.md', 'Files/b.pdf'])
    fireEvent.keyUp(screen.getByRole('button', { name: 'Attached file a.md, press Delete to detach' }), { key: 'Delete' })
    expect(screen.getAllByTestId('attached-file').map((chip) => chip.getAttribute('data-file'))).toEqual(['Files/b.pdf'])
  })
})

describe('parseStoredFiles', () => {
  test('keeps unique paths in Files from what was stored', () => {
    expect(parseStoredFiles(['Files/a.md', 'Files/a.md', 'Files/', 'Thesis/x.md', 'a.md', 3, 'Files/sub/b.md'])).toEqual(['Files/a.md', 'Files/sub/b.md'])
    expect(parseStoredFiles(undefined)).toEqual([])
  })
})

describe('parseStoredFolders', () => {
  test('keeps unique folder names from what was stored', () => {
    expect(parseStoredFolders(['A', 'A', 'b/c', '', 3, 'B'])).toEqual(['A', 'B'])
    expect(parseStoredFolders('A')).toEqual([])
    expect(parseStoredFolders(undefined)).toEqual([])
  })
})
