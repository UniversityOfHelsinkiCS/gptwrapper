type Currency = 'USD' | 'EUR'

type FormatOptions = { currency?: Currency; decimals?: number; signDisplay?: Intl.NumberFormatOptions['signDisplay'] }

// The Azure pricing page rounds converted prices up to the shown decimals.
const ceilTo = (value: number, decimals: number) => {
  const scale = 10 ** decimals
  return Math.ceil(parseFloat((value * scale).toPrecision(15))) / scale
}

export const formatPrice = (value: number, language: string, { currency = 'USD', decimals = 4, signDisplay }: FormatOptions = {}) =>
  new Intl.NumberFormat(language, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: decimals, signDisplay }).format(
    currency === 'EUR' ? ceilTo(value, decimals) : value,
  )

export const formatUsdEur = (usd: number, eurPerUsd: number | null, language: string) =>
  eurPerUsd === null ? formatPrice(usd, language) : `${formatPrice(usd, language)} (${formatPrice(usd * eurPerUsd, language, { currency: 'EUR' })})`
