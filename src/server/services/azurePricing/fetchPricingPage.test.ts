// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { parsePricingPage } from './fetchPricingPage'

const amount = (sweden: number) =>
  `<span class='price-data '  data-amount='{"regional":{"europe-north":${sweden},"sweden-central":${sweden},"us-east":0.01}}' data-disclaimer='False' data-decimals="2"><span class='price-value'>$-</span></span>`

const row = (label: string, cell: string, batch = '') => `
<tr>
  <td>${label}</td>
  <td>
    ${cell}
  </td>
  ${batch}
</tr>`

const page = `
<table>
  <thead><tr><th>Model</th><th>Pricing (1M Tokens)</th></tr></thead>
  <tbody>
    ${row(
      'GPT-6.2 Sol (short context) Data Zone',
      `Input: ${amount(2.4)}<br />
      Cached Input: ${amount(0.12)}<br />
      Cache writes (30 min): ${amount(3)}<br />
      Cache writes (12hr): ${amount(6)}<br />
      Output: ${amount(12)}`,
    )}
    ${row(
      'GPT-4o-2024-1120 US/EU – Data Zones',
      `Input: ${amount(2.75)}<br />
      Cached Input: ${amount(1.375)}<br />
      Output: ${amount(11)}`,
      `<td>Input: ${amount(1.5)}<br />Output: ${amount(6)}</td>`,
    )}
    ${row('GPT-6.1 Sol (short context) Data Zone', `Input: ${amount(2.4)}<br />Cache writes: ${amount(3)}<br />Output: ${amount(12)}`)}
    ${row('GPT-5.4 (&lt;272k context length) Data Zone', `Input: ${amount(2.75)}<br />Output: ${amount(16.5)}`)}
  </tbody>
</table>
<table>
  <tbody>
    ${row('GPT-6.2 Sol (short context) Data Zone', `Input: ${amount(99)}<br />Output: ${amount(99)}`)}
  </tbody>
</table>`

describe('parsePricingPage', () => {
  const { rows, eurPerUsd } = parsePricingPage(
    `<script>global.currencyData = {"usd":{"name":"USD","modernConversion":1.0},"eur":{"name":"EUR","conversion":0.86647,"modernConversion":0.8977063602495623681493783383}};</script>${page}`,
  )

  test('reads the Standard prices of a row in the region, the 30 min cache write as the cache write', () => {
    expect(rows.get('GPT-6.2 Sol (short context) Data Zone')).toEqual({ input: 2.4, cachedInput: 0.12, cacheWrite: 3, output: 12 })
  })

  test('ignores the Batch column', () => {
    expect(rows.get('GPT-4o-2024-1120 US/EU – Data Zones')).toEqual({ input: 2.75, cachedInput: 1.375, output: 11 })
  })

  test('reads a plain "Cache writes" as the cache write', () => {
    expect(rows.get('GPT-6.1 Sol (short context) Data Zone')?.cacheWrite).toBe(3)
  })

  test('decodes HTML entities in the label', () => {
    expect(rows.get('GPT-5.4 (<272k context length) Data Zone')).toEqual({ input: 2.75, output: 16.5 })
  })

  test('reads the EUR rate the page converts with', () => {
    expect(eurPerUsd).toBe(0.897706)
  })

  test('has no EUR rate when the page has none', () => {
    expect(parsePricingPage(page).eurPerUsd).toBeNull()
  })

  test('throws when the page has no prices', () => {
    expect(() => parsePricingPage('<html><body>Redesigned</body></html>')).toThrow('No prices found')
  })
})
