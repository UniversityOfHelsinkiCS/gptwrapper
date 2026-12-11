import { cleanup, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ApiUser } from '../../../shared/types'

const budget = (limit: number) => ({ limit, base: 2.5, bonuses: [], userBonusPercent: null })

const apiUsers: ApiUser[] = [
  { id: 'u1', username: 'cheap', firstNames: 'C', lastName: 'Heap', studentNumber: null, usage: 900, cost: 0.5, budget: budget(2.5), apiKeyNames: ['a'] },
  {
    id: 'u2',
    username: 'spender',
    firstNames: 'S',
    lastName: 'Pender',
    studentNumber: null,
    usage: 100,
    cost: 3,
    budget: { limit: 8.75, base: 2.5, bonuses: [{ courseId: 'otm-1', name: { fi: 'Kurssi', en: 'Course', sv: 'Kurs' }, percent: 200 }], userBonusPercent: 50 },
    apiKeyNames: ['b'],
  },
]
const apiUsersQuery = { data: apiUsers, isLoading: false, error: null, refetch: vi.fn() }
const mutation = { mutate: vi.fn() }
let tokensEnforced = false

vi.mock('../../hooks/useApiUsers', () => ({ default: () => apiUsersQuery }))
vi.mock('../../hooks/useResetUsageMutation', () => ({ default: () => mutation }))
vi.mock('../../hooks/useUsageEnforcement', () => ({ useTokensEnforced: () => tokensEnforced }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))

import en from '../../locales/en.json'
import ApiUsers from './ApiUsers'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
afterEach(cleanup)

const renderPage = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <ApiUsers />
    </I18nextProvider>,
  )

const rowUsernames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelectorAll('td')[0]?.textContent)

describe('ApiUsers', () => {
  beforeEach(() => {
    tokensEnforced = false
  })

  test('shows the weekly cost against the budget under cost enforcement, highest cost first', () => {
    renderPage()

    expect(screen.getByRole('columnheader', { name: en.admin.weeklyCost })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: en.admin.generalUsage })).toBeNull()
    expect(screen.queryByRole('button', { name: en.admin.resetTokens })).toBeNull()
    expect(screen.getByText('€3.00 / €8.75')).toBeTruthy()
    expect(screen.getByText('34 %')).toBeTruthy()
    expect(screen.getByText('+200 % Course')).toBeTruthy()
    expect(screen.getByText('+50 % personal boost')).toBeTruthy()
    expect(screen.getAllByText('Base €2.50')).toHaveLength(2)
    expect(rowUsernames()).toEqual(['spender', 'cheap'])
  })

  test('shows tokens and resets under token enforcement, most tokens first', () => {
    tokensEnforced = true
    renderPage()

    expect(screen.getByRole('columnheader', { name: en.admin.generalUsage })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: en.admin.weeklyCost })).toBeNull()
    expect(screen.getAllByRole('button', { name: en.admin.resetTokens })).toHaveLength(2)
    expect(rowUsernames()).toEqual(['cheap', 'spender'])
  })
})
