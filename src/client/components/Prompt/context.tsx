import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import type { PromptEditorFormContextValue, PromptEditorContextValue } from 'src/client/types'
import safeLocalStorage from '../../util/safeLocalStorage'

export const PromptEditorFormContext = createContext<PromptEditorFormContextValue | null>(null)

export const usePromptEditorForm = () => {
  const ctx = useContext(PromptEditorFormContext)
  if (!ctx) throw new Error('usePromptEditorForm must be used inside PromptEditorFormProvider')
  return ctx
}

export const PromptEditorState = createContext<PromptEditorContextValue | null>(null)

export const usePromptEditorState = () => {
  const ctx = useContext(PromptEditorState)

  if (!ctx) {
    throw new Error('usePromptEditorState must be used inside PromptEditorStateProvider')
  }

  return ctx
}

/**
 * Returns a function that asks before unsaved prompt editor changes are thrown away. It returns true when it is fine to
 * go on: there were no changes, or the user chose to discard them (the cached draft is then removed too).
 */
export const useConfirmDiscardChanges = () => {
  const { t } = useTranslation()
  const { hasChanges, setHasChanges, cacheKey, setCacheKey } = usePromptEditorState()

  return () => {
    if (!hasChanges) return true

    if (!window.confirm(t('prompt:unSavedChanges'))) return false

    setHasChanges(false)
    safeLocalStorage.removeItem(cacheKey)
    setCacheKey('')
    return true
  }
}
