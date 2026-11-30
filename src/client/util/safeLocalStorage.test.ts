import { describe, test, expect, afterEach } from 'vitest'
import safeStorage, { isQuotaExceededError } from './safeLocalStorage'

const realStorage = globalThis.localStorage
const setGlobalStorage = (value: unknown) => {
  Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true })
}

const s = safeStorage

const brokenStorage = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuoteExceededError')
  },
  removeItem: () => {
    throw new Error('SecurityError')
  },
}

afterEach(() => {
  setGlobalStorage(realStorage)
})

describe('safeStorage', () => {
  test('setting, getting and removing works', () => {
    expect(s.getItem('capital')).toBe(null)
    s.setItem('capital', 'Helsinki')
    expect(s.getItem('capital')).toBe('Helsinki')
    s.removeItem('capital')
    expect(s.getItem('capital')).toBe(null)
  })

  test('throwing storage returns null', () => {
    setGlobalStorage(brokenStorage)

    expect(s.getItem('dip')).toBe(null)
    expect(s.setItem('dip', 'dap')).toBe(null)
    expect(s.removeItem('dip')).toBe(null)
  })

  test('undefined storage does not throw', () => {
    setGlobalStorage(undefined)
    expect(() => s.setItem('a', 'b')).not.toThrow()
    expect(() => s.getItem('a')).not.toThrow()
    expect(() => s.removeItem('a')).not.toThrow()
  })
})

describe('trySetItem', () => {
  test('reports a successful write', () => {
    expect(s.trySetItem('capital', 'Helsinki')).toBe('ok')
    expect(s.getItem('capital')).toBe('Helsinki')
  })

  test('reports a full storage', () => {
    setGlobalStorage({
      ...brokenStorage,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    })
    expect(s.trySetItem('a', 'b')).toBe('quota')
  })

  test('reports other failures and missing storage as unavailable', () => {
    setGlobalStorage(brokenStorage)
    expect(s.trySetItem('a', 'b')).toBe('unavailable')
    setGlobalStorage(undefined)
    expect(s.trySetItem('a', 'b')).toBe('unavailable')
  })
})

describe('isQuotaExceededError', () => {
  test('knows the names and codes browsers use', () => {
    expect(isQuotaExceededError(new DOMException('full', 'QuotaExceededError'))).toBe(true)
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true)
    expect(isQuotaExceededError({ code: 22 })).toBe(true)
    expect(isQuotaExceededError(new Error('SecurityError'))).toBe(false)
    expect(isQuotaExceededError(null)).toBe(false)
  })
})
