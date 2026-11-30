import { createContext, useContext } from 'react'
import { useSearchParams } from 'react-router-dom'

const EmbeddedContext = createContext(false)

/** Whether the app runs embedded (in an iframe, for example in Moodle): `?embedded=true`. */
export const isEmbeddedSearch = (searchParams: URLSearchParams) => searchParams.get('embedded') === 'true'

export const EmbeddedProvider = ({ children }) => {
  const [searchParams] = useSearchParams()

  return <EmbeddedContext.Provider value={isEmbeddedSearch(searchParams)}>{children}</EmbeddedContext.Provider>
}

export const useIsEmbedded = () => useContext(EmbeddedContext)
