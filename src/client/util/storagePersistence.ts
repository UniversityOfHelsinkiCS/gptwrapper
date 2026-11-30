import safeLocalStorage from './safeLocalStorage'

// The key predates conversations, which ask too: it was My files' flag. One request per browser covers both.
const PERSIST_REQUESTED_KEY = 'myFilesPersistRequested'

/**
 * Asks the browser once (per browser) not to evict OPFS and the rest of this site's storage under storage pressure.
 * The answer is not shown: browsers decide silently.
 */
export const requestStoragePersistenceOnce = async () => {
  if (safeLocalStorage.getItem(PERSIST_REQUESTED_KEY) || typeof navigator === 'undefined' || !navigator.storage?.persist) return
  safeLocalStorage.setItem(PERSIST_REQUESTED_KEY, 'true')
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch {
    // Not fatal: the storage works without persistence, it is just evictable.
  }
}
