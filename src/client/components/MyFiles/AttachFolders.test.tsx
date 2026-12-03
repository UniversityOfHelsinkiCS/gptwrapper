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

const Harness = ({ store, initial }: { store: MyFilesStore; initial: ChatAttachments }) => {
  const [attached, setAttached] = useState(initial)
  return <AttachFolders store={store} attached={attached} onChange={setAttached} />
}

const renderAttach = (store: MyFilesStore, folders: string[] = [], files: string[] = []) =>
  render(
    <I18nextProvider i18n={i18n}>
      <Harness store={store} initial={{ folders, files }} />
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

describe('AttachFolders', () => {
  test('lists the own folders of My files and attaches one', async () => {
    renderAttach(await storeWithFolders())
    fireEvent.click(screen.getByRole('button', { name: 'Attach folders or files from My files' }))

    const options = await screen.findAllByRole('menuitemcheckbox')
    expect(options.map((option) => option.textContent)).toEqual(['Course notes', 'Thesis'])
    expect(options[0].getAttribute('aria-checked')).toBe('false')

    fireEvent.click(options[0])
    // The open menu hides the rest of the page from the accessibility tree
    expect(screen.getByRole('button', { name: 'Attached folder Course notes, press Delete to detach', hidden: true })).toBeTruthy()
    expect(screen.getAllByRole('menuitemcheckbox')[0].getAttribute('aria-checked')).toBe('true')
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'my_files', action: 'attach_folder' }]])
  })

  test('detaching from the menu sends no event', async () => {
    renderAttach(await storeWithFolders(), ['Thesis'])
    fireEvent.click(screen.getByRole('button', { name: 'Attach folders or files from My files' }))
    const options = await screen.findAllByRole('menuitemcheckbox')
    expect(options[1].getAttribute('aria-checked')).toBe('true')
    fireEvent.click(options[1])
    expect(screen.getAllByRole('menuitemcheckbox')[1].getAttribute('aria-checked')).toBe('false')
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
    fireEvent.click(screen.getByRole('button', { name: 'Attach folders or files from My files' }))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Add folders in My files first.', 'Close'])
  })

  test('closes the menu from its Close item, as selecting folders keeps it open', async () => {
    renderAttach(await storeWithFolders())
    fireEvent.click(screen.getByRole('button', { name: 'Attach folders or files from My files' }))
    fireEvent.click(await screen.findByTestId('attach-folders-close'))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})

const storeWithFiles = async () => {
  const store = createMemoryStore()
  await store.write('Thesis/draft.md', 'x')
  await store.write('Files/b.pdf', 'x')
  await store.write('Files/a.md', 'x')
  return store
}

const openFilesSubMenu = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Attach folders or files from My files' }))
  await screen.findAllByTestId('attach-folder-option')
  const filesItem = document.querySelector<HTMLElement>('[data-folder="Files"]')!
  expect(filesItem.getAttribute('aria-haspopup')).toBe('menu')
  fireEvent.click(filesItem)
  await screen.findByTestId('attach-whole-folder-option')
  return filesItem
}

describe('AttachFolders, Files submenu', () => {
  test('Files opens a submenu with the whole folder and its single files', async () => {
    renderAttach(await storeWithFiles())
    const filesItem = await openFilesSubMenu()
    expect(filesItem.getAttribute('aria-expanded')).toBe('true')
    // Files is last, after the other folders, which stay checkboxes in the main menu
    expect(screen.getAllByTestId('attach-folder-option').map((option) => option.getAttribute('data-folder'))).toEqual(['Thesis', 'Files'])
    expect(screen.getByRole('menuitemcheckbox', { name: 'Thesis', hidden: true })).toBeTruthy()
    const subMenu = screen.getByTestId('attach-files-menu')
    const options = Array.from(subMenu.querySelectorAll('[role="menuitemcheckbox"]'))
    expect(options.map((option) => option.textContent)).toEqual(['Whole folder', 'a.md', 'b.pdf'])
    expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
  })

  test('attaches a single file, shown with its own chip and counted on the Files item', async () => {
    renderAttach(await storeWithFiles())
    await openFilesSubMenu()
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'b.pdf' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'b.pdf' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('button', { name: 'Attached file b.pdf, press Delete to detach', hidden: true })).toBeTruthy()
    expect(screen.getByText('Files attached: 1')).toBeTruthy()
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'my_files', action: 'attach_file' }]])
  })

  test('attaching the whole folder replaces its single files, which are then checked and disabled', async () => {
    renderAttach(await storeWithFiles(), [], ['Files/a.md'])
    await openFilesSubMenu()
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Whole folder' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Whole folder' }).getAttribute('aria-checked')).toBe('true')
    for (const name of ['a.md', 'b.pdf']) {
      const option = screen.getByRole('menuitemcheckbox', { name })
      expect(option.getAttribute('aria-checked')).toBe('true')
      expect(option.getAttribute('aria-disabled')).toBe('true')
    }
    expect(screen.queryAllByTestId('attached-file')).toHaveLength(0)
    expect(screen.getAllByTestId('attached-folder').map((chip) => chip.getAttribute('data-folder'))).toEqual(['Files'])
    // The Files item has no checkbox of its own; it says what is attached
    expect(screen.getByText('Whole folder attached')).toBeTruthy()
  })

  test('ArrowLeft closes the submenu and keeps the main menu open', async () => {
    renderAttach(await storeWithFiles())
    await openFilesSubMenu()
    fireEvent.keyDown(screen.getByRole('menuitemcheckbox', { name: 'Whole folder' }), { key: 'ArrowLeft' })
    await waitFor(() => expect(screen.queryByTestId('attach-whole-folder-option')).toBeNull())
    expect(screen.getByRole('menuitem', { name: 'Files' }).getAttribute('aria-expanded')).toBe('false')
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
