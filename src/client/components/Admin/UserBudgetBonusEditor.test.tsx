import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const mutateAsync = vi.fn()
const mutation = { mutateAsync, isPending: false }

vi.mock('../../hooks/useUserBudgetBonusMutation', () => ({ default: () => mutation }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))

import en from '../../locales/en.json'
import { UserBudgetBonusEditor } from './UserBudgetBonusEditor'
import { enqueueSnackbar } from '../common/Snackbar'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const renderEditor = (budgetBonusPercent: number | null) =>
  render(
    <I18nextProvider i18n={i18n}>
      <UserBudgetBonusEditor user={{ id: 'u1', username: 'maija', firstNames: 'Maija', lastName: 'M', budgetBonusPercent } as any} />
    </I18nextProvider>,
  )

const openDialog = () => fireEvent.click(screen.getByTestId('user-boost-open-u1'))
const input = () => screen.getByLabelText('Limit boost (max 300%)') as HTMLInputElement

describe('UserBudgetBonusEditor', () => {
  test('the button names the user and shows the current boost', () => {
    renderEditor(50)

    const button = screen.getByTestId('user-boost-open-u1')
    expect(button.textContent).toBe('Boost limit (+50 %)')
    expect(button.getAttribute('aria-label')).toBe('Boost limit (+50 %): Maija M')
  })

  test('sets a boost in the dialog, closes it and shows the new boost on the button', async () => {
    mutateAsync.mockResolvedValueOnce({ id: 'u1', budgetBonusPercent: 100 })
    renderEditor(null)
    openDialog()

    expect(screen.getByRole('dialog', { name: 'Boost the limit of Maija M' })).toBeTruthy()
    fireEvent.change(input(), { target: { value: '100' } })
    fireEvent.click(screen.getByTestId('user-boost-save-u1'))

    await vi.waitFor(() => expect(screen.getByTestId('user-boost-open-u1').textContent).toBe('Boost limit (+100 %)'))
    expect(mutateAsync).toHaveBeenCalledWith({ userId: 'u1', budgetBonusPercent: 100 })
    expect(enqueueSnackbar).toHaveBeenCalledWith('Limit boosted by 100 %', { variant: 'success' })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('an emptied field removes the boost', async () => {
    mutateAsync.mockResolvedValueOnce({ id: 'u1', budgetBonusPercent: null })
    renderEditor(50)
    openDialog()

    fireEvent.change(input(), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('user-boost-save-u1'))

    await vi.waitFor(() => expect(screen.getByTestId('user-boost-open-u1').textContent).toBe('Boost limit'))
    expect(mutateAsync).toHaveBeenCalledWith({ userId: 'u1', budgetBonusPercent: null })
  })

  test('ignores input over 300%', () => {
    renderEditor(null)
    openDialog()

    fireEvent.change(input(), { target: { value: '300' } })
    fireEvent.change(input(), { target: { value: '301' } })

    expect(input().value).toBe('300')
  })
})
