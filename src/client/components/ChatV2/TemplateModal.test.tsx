import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'

import en from '../../locales/en.json'
import { PromptEditorState } from '../Prompt/context'
import TemplateModal from './TemplateModal'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
afterEach(cleanup)

const editorState = { hasChanges: false, setHasChanges: () => {}, cacheKey: '', setCacheKey: () => {} }

const CurrentPath = () => <div data-testid="current-path">{useLocation().pathname}</div>

const renderModal = (title?: string) =>
  render(
    <MemoryRouter initialEntries={['/statistics/courses/course/cur-1/settings']}>
      <I18nextProvider i18n={i18n}>
        <PromptEditorState.Provider value={editorState as any}>
          <Routes>
            <Route
              path="/statistics/courses/course/*"
              element={
                <TemplateModal open root="/statistics/courses" title={title}>
                  <div />
                </TemplateModal>
              }
            />
            <Route path="*" element={<CurrentPath />} />
          </Routes>
        </PromptEditorState.Provider>
      </I18nextProvider>
    </MemoryRouter>,
  )

describe('TemplateModal', () => {
  test('shows the given title, and closing goes to its root', () => {
    renderModal(en.course.courseView)

    expect(screen.getByRole('heading', { name: en.course.courseView })).toBeTruthy()
    fireEvent.click(screen.getByTestId('close-modal'))

    expect(screen.getByTestId('current-path').textContent).toBe('/statistics/courses')
  })
})
