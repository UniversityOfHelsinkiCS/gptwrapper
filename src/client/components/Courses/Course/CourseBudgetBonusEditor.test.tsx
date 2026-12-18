import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const mutateAsync = vi.fn()
const mutation = { mutateAsync, isPending: false }

vi.mock('../../../hooks/useCourseMutation', () => ({
  useEditCourseMutation: () => mutation,
}))
vi.mock('../../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('../../common/accessibility/SnackbarAnnouncer', () => ({ announceToScreenReader: vi.fn(), forgetScreenReaderMessage: vi.fn() }))

import en from '../../../locales/en.json'
import { CourseBudgetBonusEditor } from './CourseBudgetBonusEditor'
import { enqueueSnackbar } from '../../common/Snackbar'
import { announceToScreenReader, forgetScreenReaderMessage } from '../../common/accessibility/SnackbarAnnouncer'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const editor = (budgetBonusPercent: number | null) => (
  <I18nextProvider i18n={i18n}>
    <CourseBudgetBonusEditor course={{ courseId: 'cur-1', budgetBonusPercent } as any} />
  </I18nextProvider>
)

const renderEditor = (budgetBonusPercent: number | null) => {
  const { rerender } = render(editor(budgetBonusPercent))
  return {
    rerender,
    input: screen.getByRole('textbox', { name: en.course.budgetBonusTitle }) as HTMLInputElement,
    save: screen.getByRole('button', { name: en.common.save }) as HTMLButtonElement,
  }
}

describe('CourseBudgetBonusEditor', () => {
  test('is labelled and shows the helper text', () => {
    renderEditor(null)

    expect(screen.getByText(en.course.budgetBonusTitle)).toBeTruthy()
    expect(screen.getByText(en.course.budgetBonusHelp)).toBeTruthy()
  })

  test('sets a bonus on a course without one', async () => {
    const { input, save } = renderEditor(null)
    expect(input.value).toBe('')
    expect(save.getAttribute('aria-disabled')).toBe('true')

    fireEvent.change(input, { target: { value: '100' } })
    fireEvent.click(save)

    expect(mutateAsync).toHaveBeenCalledWith({ budgetBonusPercent: 100 })
    await vi.waitFor(() => expect(enqueueSnackbar).toHaveBeenCalledWith('Course budget bonus set to 100 %', { variant: 'success' }))
  })

  test('changes an existing bonus', () => {
    const { input, save } = renderEditor(50)
    expect(input.value).toBe('50')

    fireEvent.change(input, { target: { value: '75' } })
    fireEvent.click(save)

    expect(mutateAsync).toHaveBeenCalledWith({ budgetBonusPercent: 75 })
  })

  test('clears the bonus when the field is emptied', async () => {
    const { input, save } = renderEditor(50)

    fireEvent.change(input, { target: { value: '' } })
    expect(save.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(save)

    expect(mutateAsync).toHaveBeenCalledWith({ budgetBonusPercent: null })
    await vi.waitFor(() => expect(enqueueSnackbar).toHaveBeenCalledWith(en.course.budgetBonusCleared, { variant: 'success' }))
  })

  test.each([
    ['-5', '5'],
    ['1.5', '15'],
    ['20%', '20'],
  ])('keeps only the digits of "%s"', (typed, shown) => {
    const { input } = renderEditor(null)
    fireEvent.change(input, { target: { value: typed } })

    expect(input.value).toBe(shown)
  })

  test('a preset fills in the field, and the current bonus is told', () => {
    const { input, save } = renderEditor(50)
    expect(screen.getByText(/Current bonus: \+50 %/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '+50 %' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '+200 %' }))
    expect(input.value).toBe('200')
    // Screen reader users are told that the choice still has to be saved
    expect(announceToScreenReader).toHaveBeenLastCalledWith('+200 % chosen in the field. Save the change with the Save button.')
    fireEvent.click(screen.getByRole('button', { name: '+50 %' }))
    expect(announceToScreenReader).toHaveBeenLastCalledWith('+50 % is already saved.')
    fireEvent.click(screen.getByRole('button', { name: en.course.noBonus }))
    expect(input.value).toBe('')
    expect(save.getAttribute('aria-disabled')).toBeNull()
  })

  test('focus goes to the title after saving, and the reminder to save is not repeated', async () => {
    const { save, rerender } = renderEditor(null)
    fireEvent.click(screen.getByRole('button', { name: '+100 %' }))
    save.focus()
    fireEvent.click(save)
    await vi.waitFor(() => expect(enqueueSnackbar).toHaveBeenCalled())
    rerender(editor(100))

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: en.course.budgetBonusTitle }))
    expect(forgetScreenReaderMessage).toHaveBeenCalledWith('+100 % chosen in the field. Save the change with the Save button.')
  })

  test('ignores input over the maximum', () => {
    const { input } = renderEditor(null)
    fireEvent.change(input, { target: { value: '300' } })
    fireEvent.change(input, { target: { value: '301' } })

    expect(input.value).toBe('300')
  })

  test('shows the error when saving fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('Forbidden'))
    const { input, save } = renderEditor(null)

    fireEvent.change(input, { target: { value: '10' } })
    fireEvent.click(save)

    await vi.waitFor(() => expect(screen.getByText('Forbidden')).toBeTruthy())
  })

  test('a save button that cannot be used keeps focus and does not save', () => {
    const { save } = renderEditor(100)
    save.focus()
    fireEvent.click(save)

    expect(save.disabled).toBe(false)
    expect(document.activeElement).toBe(save)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  test('moves focus to the title after saving, and keeps it there when the saved bonus comes back from the server', async () => {
    const { input, save, rerender } = renderEditor(null)
    fireEvent.change(input, { target: { value: '200' } })
    save.focus()
    fireEvent.click(save)
    await vi.waitFor(() => expect(enqueueSnackbar).toHaveBeenCalled())
    const title = screen.getByRole('heading', { name: en.course.budgetBonusTitle })
    expect(document.activeElement).toBe(title)

    rerender(editor(200))

    expect(document.activeElement).toBe(title)
    expect(screen.getByText(/Current bonus: \+200 %/)).toBeTruthy()
    expect(input.value).toBe('200')
    expect(save.getAttribute('aria-disabled')).toBe('true')
  })
})
