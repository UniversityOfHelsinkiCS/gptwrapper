/** Result of `trySetItem`: `quota` when the storage is full, `unavailable` when there is no storage or it refused the write for another reason. */
export type SetItemResult = 'ok' | 'quota' | 'unavailable'

/** Browsers name the error differently, and old ones only set the code. */
export const isQuotaExceededError = (error: unknown): boolean => {
  const { name, code } = (error ?? {}) as { name?: string; code?: number }
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014
}

class SafeStorage {
  private get storage(): Storage | undefined {
    try {
      return globalThis.localStorage ?? undefined
    } catch {
      return undefined
    }
  }

  public getItem(key: string) {
    return this.run((s) => s.getItem(key))
  }

  public setItem(key: string, value: string) {
    return this.run((s) => s.setItem(key, value))
  }

  /** Like `setItem`, but tells why a write failed, so callers can react to a full storage. */
  public trySetItem(key: string, value: string): SetItemResult {
    const s = this.storage
    if (!s) return 'unavailable'
    try {
      s.setItem(key, value)
      return 'ok'
    } catch (error) {
      return isQuotaExceededError(error) ? 'quota' : 'unavailable'
    }
  }

  /** All keys in the storage, none when there is no storage. */
  public keys(): string[] {
    return (
      this.run((s) => {
        const keys: string[] = []
        for (let i = 0; i < s.length; i++) {
          const key = s.key(i)
          if (key !== null) keys.push(key)
        }
        return keys
      }) ?? []
    )
  }

  public removeItem(key: string) {
    return this.run((s) => s.removeItem(key))
  }

  private run<T>(action: (storage: Storage) => T): T | null {
    const s = this.storage
    if (!s) return null
    try {
      return action(s)
    } catch {
      return null
    }
  }
}

const safeLocalStorage = new SafeStorage()

export default safeLocalStorage
