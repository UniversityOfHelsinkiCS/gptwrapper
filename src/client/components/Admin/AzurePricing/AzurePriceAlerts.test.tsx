import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../util/queryClient', async () => {
  const { QueryClient } = await import('@tanstack/react-query')
  return { default: new QueryClient() }
})
vi.mock('../../../util/apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

import type { AzurePriceAlert } from '@shared/azurePricing'
import en from '../../../locales/en.json'
import { useAzurePriceAlerts } from '../../../hooks/useAzurePricing'
import apiClient from '../../../util/apiClient'
import queryClient from '../../../util/queryClient'
import AzurePriceAlerts from './AzurePriceAlerts'

const i18n = i18next.createInstance()

const alert: AzurePriceAlert = {
  id: 'alert-1',
  displayName: 'GPT-5.1',
  longContext: false,
  priceField: 'output',
  baselinePrice: 9.8748,
  azurePrice: 11.5,
  eurPerUsd: 0.9,
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>{children}</MemoryRouter>
    </I18nextProvider>
  </QueryClientProvider>
)

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => {
  queryClient.clear()
  vi.mocked(apiClient.get).mockResolvedValue({ data: [alert] })
  vi.mocked(apiClient.post).mockResolvedValue({ data: undefined })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AzurePriceAlerts', () => {
  test('shows the model, price field and the exact old and new price', () => {
    render(<AzurePriceAlerts alerts={[alert]} />, { wrapper })

    const text = screen.getByRole('status').textContent ?? ''
    expect(text).toContain('GPT-5.1 (Output)')
    expect(text).toContain('$11.50')
    expect(text).toContain('from $9.8748 (€8.8874) to $11.50 (€10.35)')
    expect(screen.getByRole('link', { name: 'View prices' }).getAttribute('href')).toBe('/admin/azure-pricing')
  })

  test('acknowledging posts the alert id', async () => {
    render(<AzurePriceAlerts alerts={[alert]} />, { wrapper })

    fireEvent.click(screen.getByRole('button', { name: 'Accept new price of GPT-5.1 (Output)' }))

    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/admin/azure-price-alerts/alert-1/acknowledge'))
  })

  test('names the long context price of a model', () => {
    render(<AzurePriceAlerts alerts={[{ ...alert, displayName: 'GPT-6 Luna', longContext: true }]} />, { wrapper })

    expect(screen.getByRole('status').textContent).toContain('GPT-6 Luna (long context) (Output)')
    expect(screen.getByRole('button', { name: 'Accept new price of GPT-6 Luna (long context) (Output)' })).toBeTruthy()
  })

  test('renders nothing without alerts', () => {
    const { container } = render(<AzurePriceAlerts alerts={[]} />, { wrapper })

    expect(container.textContent).toBe('')
  })
})

describe('useAzurePriceAlerts', () => {
  test('does not call the admin API when disabled (non-admins)', async () => {
    const { result } = renderHook(() => useAzurePriceAlerts(false), { wrapper })

    expect(result.current.alerts).toEqual([])
    expect(apiClient.get).not.toHaveBeenCalled()
  })

  test('fetches the open alerts when enabled', async () => {
    const { result } = renderHook(() => useAzurePriceAlerts(true), { wrapper })

    await waitFor(() => expect(result.current.alerts).toEqual([alert]))
    expect(apiClient.get).toHaveBeenCalledWith('/admin/azure-price-alerts')
  })
})
