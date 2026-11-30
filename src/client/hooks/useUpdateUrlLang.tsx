import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import useCurrentUser from '../hooks/useCurrentUser'
import { useCallback, useEffect } from 'react'
import { LANGUAGES, LanguageSchema, type Locale } from '@shared/lang'
import safeLocalStorage from '../util/safeLocalStorage'

export const useUpdateUrlLang = () => {
  const { i18n } = useTranslation()
  const { user } = useCurrentUser()
  const [params, setParams] = useSearchParams()

  // sets the local lang state to match the newlang if the newLang is supported
  const setLang = useCallback(
    (newLang: keyof Locale) => {
      if (!LANGUAGES.includes(newLang)) {
        console.error('Invalid language', newLang)
        return
      }
      safeLocalStorage.setItem('lang', newLang)
      i18n.changeLanguage(newLang)

      // We don't want ?lang= to stick around since it makes it annoying to navigate, so clear the param. Replace,
      // because pushing here would leave a duplicate history entry on every page, which the user then has to press back
      // through twice. Only when there is one: this runs on mount and when the user loads, and navigating with these
      // (possibly stale) params would undo the navigations that other effects make in the same commit.
      if (!params.has('lang')) return
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete('lang')
          return next
        },
        { replace: true },
      )
    },
    [i18n, params, setParams],
  )

  useEffect(() => {
    const updatedLangFromLocal = LanguageSchema.safeParse(safeLocalStorage.getItem('lang'))
    const langParam = LanguageSchema.safeParse(params.get('lang'))

    if (langParam.success) {
      setLang(langParam.data)
      return
    }

    if (updatedLangFromLocal.success) {
      setLang(updatedLangFromLocal.data)
      return
    }

    if (user?.language) {
      setLang(user.language)
    }
  }, [user])

  // useEffect(() => {
  //   if (i18n.language !== safeLocalStorage.getItem('lang')) {
  //     setLang(i18n.language)
  //   }
  // }, [i18n.language])

  return {}
}
