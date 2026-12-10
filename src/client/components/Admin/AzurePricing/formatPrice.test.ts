import { describe, expect, test } from 'vitest'

import { formatPrice, formatUsdEur } from './formatPrice'

describe('formatPrice', () => {
  test('rounds converted euro prices up like the Azure pricing page', () => {
    expect(formatPrice(3 * 0.9115354815186181, 'en', { currency: 'EUR', decimals: 2 })).toBe('€2.74')
    expect(formatPrice(9.8748 * 0.9, 'en', { currency: 'EUR' })).toBe('€8.8874')
  })

  test('does not round up exact euro amounts', () => {
    expect(formatPrice(1.1 * 2, 'en', { currency: 'EUR', decimals: 2 })).toBe('€2.20')
  })

  test('rounds dollar prices to the nearest cent', () => {
    expect(formatPrice(2.7346, 'en', { decimals: 2 })).toBe('$2.73')
  })

  test('shows the sign of a price change', () => {
    expect(formatPrice(11.5 - 9.8748, 'en', { signDisplay: 'always' })).toBe('+$1.6252')
  })
})

describe('formatUsdEur', () => {
  test('adds the euro price when the rate is known', () => {
    expect(formatUsdEur(11.5, 0.9, 'en')).toBe('$11.50 (€10.35)')
    expect(formatUsdEur(11.5, null, 'en')).toBe('$11.50')
  })
})
