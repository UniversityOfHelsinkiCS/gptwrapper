import { cleanup, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import type { AzureModelPrice, AzurePricesResponse } from '@shared/azurePricing'
import en from '../../../locales/en.json'

// vitest's `define` turns an unset DEFAULT_MODEL into the string 'undefined', which src/config.ts rejects
vi.hoisted(() => {
  delete process.env.DEFAULT_MODEL
})

const pricesQuery = vi.hoisted(() => ({ current: {} as { data?: AzurePricesResponse; isLoading: boolean; isError: boolean } }))
const refresh = { mutate: vi.fn(), isPending: false, isError: false }

vi.mock('../../../hooks/useAzurePricing', () => ({
  useAzurePrices: () => pricesQuery.current,
  useRefreshAzurePricesMutation: () => refresh,
}))

import AzurePricing from '.'

const i18n = i18next.createInstance()

const wrapper = ({ children }: { children: ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>

const model = (overrides: Partial<AzureModelPrice> = {}): AzureModelPrice => ({
  modelName: 'gpt-5.1',
  displayName: 'GPT-5.1',
  longContext: false,
  enabled: true,
  meteredFields: ['input', 'output'],
  azurePrice: { input: { price: 1.2343, source: 'GPT-5.1 Data Zone' }, output: { price: 9.8748, source: 'GPT-5.1 Data Zone' } },
  baseline: { input: { price: 1.2343, source: 'GPT-5.1 Data Zone' }, output: { price: 9.8748, source: 'GPT-5.1 Data Zone' } },
  missingMeters: [],
  ...overrides,
})

const renderWith = (models: AzureModelPrice[], stale = false) => {
  pricesQuery.current = {
    data: { fetchedAt: '2026-11-27T04:00:00.000Z', stale, eurPerUsd: 0.9, models },
    isLoading: false,
    isError: false,
  }
  return render(<AzurePricing />, { wrapper })
}

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
afterEach(() => cleanup())

describe('AzurePricing', () => {
  test('lists a changed price with its reference price, new price and change', () => {
    renderWith([model({ azurePrice: { input: { price: 1.2343, source: 'GPT-5.1 Data Zone' }, output: { price: 11.5, source: 'GPT-5.1 Data Zone' } } })])

    const table = screen.getByRole('table', { name: 'Changed prices' })
    const rows = table.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(1)
    const text = rows[0].textContent ?? ''
    expect(text).toContain('GPT-5.1')
    expect(text).toContain('$9.8748')
    expect(text).toContain('€8.89')
    expect(text).toContain('$11.50')
    expect(text).toContain('€10.35')
    expect(text).toContain('+$1.6252')
  })

  test('says there are no changes when every price matches its reference price', () => {
    renderWith([model()])

    expect(screen.queryByRole('table', { name: 'Changed prices' })).toBeNull()
    expect(screen.getByText(en.admin.noPriceChanges)).toBeTruthy()
  })

  test('shows an error when the prices fail to load', () => {
    pricesQuery.current = { data: undefined, isLoading: false, isError: true }
    render(<AzurePricing />, { wrapper })

    expect(screen.getByRole('alert').textContent).toBe(en.admin.azurePricesLoadFailed)
  })

  test('warns when the automatic price check has not succeeded recently', () => {
    renderWith([model()], true)

    expect(screen.getByRole('status').textContent).toContain('has not succeeded for over a day')
  })

  test('does not warn when the last check is recent', () => {
    renderWith([model()])

    expect(screen.queryByText(/has not succeeded/)).toBeNull()
  })

  test('warns about meters missing from the price list', () => {
    renderWith([model({ missingMeters: ['gpt 5.1 cached inp Data Zone'] })])

    expect(screen.getByRole('status').textContent).toContain('GPT-5.1: gpt 5.1 cached inp Data Zone')
  })

  test('names a long context entry', () => {
    renderWith([model({ modelName: 'gpt-6-luna:long', displayName: 'GPT-6 Luna', longContext: true, missingMeters: ['GPT-6 Luna (long context) Data Zone'] })])

    expect(screen.getByRole('status').textContent).toContain('GPT-6 Luna (long context): GPT-6 Luna (long context) Data Zone')
  })
})
