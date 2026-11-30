import { describe, expect, test, vi } from 'vitest'

const changeLanguage = vi.hoisted(() => vi.fn())
vi.mock('react-i18next', () => {
  const translation = { i18n: { changeLanguage } }
  return { useTranslation: () => translation }
})
vi.mock('./useCurrentUser', () => {
  const current = { user: undefined }
  return { default: () => current }
})

import { render } from '@testing-library/react'
import { useEffect } from 'react'
import { MemoryRouter, type Location, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useUpdateUrlLang } from './useUpdateUrlLang'

/** Navigates on mount, like the chat putting a conversation in the URL (children's effects run before the app's). */
const NavigatesOnMount = ({ search }: { search: string }) => {
  const navigate = useNavigate()
  useEffect(() => {
    navigate({ search }, { replace: true })
  }, [])
  return null
}

const renderApp = (url: string, childSearch?: string) => {
  const seen: { location?: Location; type?: string } = {}
  const ShowLocation = () => {
    seen.location = useLocation()
    seen.type = useNavigationType()
    return null
  }
  const App = () => {
    useUpdateUrlLang()
    return (
      <>
        {childSearch !== undefined && <NavigatesOnMount search={childSearch} />}
        <ShowLocation />
      </>
    )
  }
  render(
    <MemoryRouter initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  )
  return seen
}

describe('useUpdateUrlLang', () => {
  test('?lang= sets the language and leaves the URL (replace), other params kept', () => {
    const seen = renderApp('/general?lang=sv&conversation=abc')
    expect(changeLanguage).toHaveBeenCalledWith('sv')
    expect(localStorage.getItem('lang')).toBe('sv')
    expect(seen.location?.search).toBe('?conversation=abc')
    expect(seen.type).toBe('REPLACE')
  })

  test('without ?lang= the URL is left alone, also when another component navigates on mount', () => {
    localStorage.setItem('lang', 'fi')
    const seen = renderApp('/general?conversation=unknown', '?new')
    expect(changeLanguage).toHaveBeenCalledWith('fi')
    expect(seen.location?.search).toBe('?new')
  })
})
