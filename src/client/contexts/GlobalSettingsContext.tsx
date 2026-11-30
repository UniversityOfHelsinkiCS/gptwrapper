import { createContext, useContext } from 'react'

/** A section of the settings dialog that it can be opened at (scrolled to and focused). */
export type SettingsSection = 'conversations'

type GlobalSettingsContextValue = {
  /** Opens the settings dialog, at `section` if given. */
  openSettings: (section?: SettingsSection) => void
}

const GlobalSettingsContext = createContext<GlobalSettingsContextValue>({ openSettings: () => {} })

export const GlobalSettingsProvider = GlobalSettingsContext.Provider

export const useOpenSettings = () => useContext(GlobalSettingsContext).openSettings
