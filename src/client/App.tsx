import { Box, Button, CircularProgress, Container, CssBaseline, Snackbar, Typography } from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { ThemeProvider } from '@mui/material/styles'
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { enUS, fiFI, svSE } from '@mui/x-date-pickers/locales'
import { fi } from 'date-fns/locale'
import { SnackbarProvider } from 'notistack'
import React, { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Outlet, useLocation, useMatches } from 'react-router-dom'
import { initShibbolethPinger } from 'unfuck-spa-shibboleth-session'
import { EmbeddedProvider, useIsEmbedded } from './contexts/EmbeddedContext'
import { GlobalSettingsProvider, type SettingsSection } from './contexts/GlobalSettingsContext'
import NotificationBanner from './components/common/NotificationBanner'
import { DarkModeProvider } from './contexts/DarkModeContext'
import useCurrentUser from './hooks/useCurrentUser'
import { AnalyticsProvider } from './stores/analytics'
import useTheme, { focusVisibleOutline } from './theme'
import type { User } from './types'
import { useUpdateUrlLang } from './hooks/useUpdateUrlLang'
import Styles from './GlobalStyles'
import './styles.css'
import GlobalMenu from './components/GlobalMenu'
import BackToChatButton from './components/BackToChatButton'
import HYLoadingSpinner from './components/ChatV2/general/HYLoadingSpinner'
import { DisclaimerModal } from './components/Disclaimer'
import { GlobalSettings } from './components/GlobalSettings'
import { ApiKeysDialog } from './components/ApiKeys/ApiKeysDialog'
import { Feedback } from './components/Feedback'
import { SuperSpeedLoginAs } from './components/Admin/SuperSpeedLoginAs'
import { useLoggedInAs } from './hooks/useLoggedInAs'
import { announceSnackbar } from './components/common/accessibility/SnackbarAnnouncer'
import PageMain from './components/common/accessibility/PageMain'
import {
  MAX_SNACKBARS,
  forgetClosedSnackbar,
  snackbarComponents,
  useCompactSnackbars,
  useMoveSnackbarsAwayFromFocus,
  useSnackbarCoverVariables,
} from './components/common/Snackbar'
import { resolveContentView, getRedirect } from './util/contentView'
import safeLocalStorage from './util/safeLocalStorage'
import { isManagementPage } from './components/BackToChatButton'

const AdminLoggedInAsBanner = () => {
  const [open, setOpen] = React.useState(false)
  const [user, setUser] = React.useState<User | null>(null)
  const { t } = useTranslation()

  useEffect(() => {
    const adminLoggedInAs = safeLocalStorage.getItem('adminLoggedInAs')
    if (adminLoggedInAs) {
      setOpen(true)
      setUser(JSON.parse(safeLocalStorage.getItem('adminLoggedInAsUser') || 'null'))
    }
  }, [])

  const handleClick = () => {
    setOpen(false)
    safeLocalStorage.removeItem('adminLoggedInAs')
    safeLocalStorage.removeItem('adminLoggedInAsUser')
    window.location.reload()
  }

  return (
    <Snackbar
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      open={open}
      message={`You are currently logged in as ${user?.studentNumber} ${user?.lastName} ${user?.firstNames}`}
      action={
        <Button color="secondary" onClick={handleClick}>
          {t('back')}
        </Button>
      }
    />
  )
}

const skipLinkSx = {
  ...visuallyHidden,
  '&:focus-visible': {
    position: 'fixed',
    top: '1rem',
    left: '1rem',
    zIndex: 1300,
    width: 'auto',
    height: 'auto',
    bgcolor: 'primary.main',
    borderRadius: '0.5rem',
    p: 1.8,
    color: 'white',
    margin: 1,
    overflow: 'visible',
    clip: 'auto',
    clipPath: 'none',
    whiteSpace: 'normal',
    ...focusVisibleOutline,
  },
}

const SkipToContent = () => {
  const { t } = useTranslation()
  const { pathname } = useLocation()

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    const target = document.querySelector<HTMLElement>('[data-skip-target]') ?? document.getElementById('main-content')
    target?.focus()
  }

  return (
    <Box component="a" href="#main-content" onClick={handleClick} sx={skipLinkSx}>
      {isManagementPage(pathname) ? t('accessibility:skipToContent') : t('accessibility:skipToChat')}
    </Box>
  )
}

const App = () => (
  <DarkModeProvider>
    <ThemedApp />
  </DarkModeProvider>
)

// Texts of the date pickers, such as the calendar button's label, in the UI language
const datePickerLocaleTexts = {
  fi: fiFI.components.MuiLocalizationProvider.defaultProps.localeText,
  sv: svSE.components.MuiLocalizationProvider.defaultProps.localeText,
  en: enUS.components.MuiLocalizationProvider.defaultProps.localeText,
}

const ThemedApp = () => {
  useUpdateUrlLang()
  const theme = useTheme()
  const { i18n } = useTranslation()
  const datePickerLocaleText = datePickerLocaleTexts[i18n.language as keyof typeof datePickerLocaleTexts] ?? datePickerLocaleTexts.en
  const [snackbarRoot, setSnackbarRoot] = React.useState<HTMLElement | null>(null)

  useEffect(() => {
    initShibbolethPinger()
  }, [])

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Styles />
      <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={fi} localeText={datePickerLocaleText}>
        <AppSnackbarProvider snackbarRoot={snackbarRoot}>
          <EmbeddedProvider>
            <AnalyticsProvider>
              <Layout snackbarRootRef={setSnackbarRoot} />
            </AnalyticsProvider>
          </EmbeddedProvider>
        </AppSnackbarProvider>
      </LocalizationProvider>
    </ThemeProvider>
  )
}

const AppSnackbarProvider = ({ snackbarRoot, children }: { snackbarRoot: HTMLElement | null; children: React.ReactNode }) => {
  useSnackbarCoverVariables(snackbarRoot)
  useMoveSnackbarsAwayFromFocus()
  const compact = useCompactSnackbars()

  return (
    <SnackbarProvider
      maxSnack={compact ? 2 : MAX_SNACKBARS}
      dense
      autoHideDuration={null}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      Components={snackbarComponents}
      onEnter={announceSnackbar}
      onClose={forgetClosedSnackbar}
      domRoot={snackbarRoot ?? undefined}
    >
      {children}
    </SnackbarProvider>
  )
}

const useEmbeddedSnackbarPlacement = () => {
  const isEmbedded = useIsEmbedded()
  useEffect(() => {
    if (!isEmbedded) return
    const rootStyle = document.documentElement.style
    rootStyle.setProperty('--snackbar-top', '18px')
    return () => {
      rootStyle.removeProperty('--snackbar-top')
    }
  }, [isEmbedded])
}

const Layout = ({ snackbarRootRef }: { snackbarRootRef: (node: HTMLElement | null) => void }) => {
  const { t } = useTranslation()
  const { user, isSuccess } = useCurrentUser()
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [settingsSection, setSettingsSection] = React.useState<SettingsSection | undefined>()
  const settingsContext = React.useMemo(
    () => ({
      openSettings: (section?: SettingsSection) => {
        setSettingsSection(section)
        setSettingsOpen(true)
      },
    }),
    [],
  )
  const [apiKeysOpen, setApiKeysOpen] = React.useState(false)
  const [disclaimerStatus, setDisclaimerStatus] = React.useState(false)
  const headerRef = React.useRef<HTMLElement>(null)
  useEmbeddedSnackbarPlacement()

  useEffect(() => {
    if (user && !user.termsAcceptedAt && !safeLocalStorage.getItem('adminLoggedInAs')) {
      setDisclaimerStatus(true)
    }
  }, [isSuccess])
  const { isLoggedInAs } = useLoggedInAs()

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: '100vh',
          height: 'auto',
        }}
      >
        <SkipToContent />
        <Box component="header" ref={headerRef}>
          <Typography component="h1" sx={visuallyHidden}>
            {t('common:appName')}
          </Typography>
          <BackToChatButton />
          <GlobalMenu
            openDisclaimer={() => setDisclaimerStatus(true)}
            openSettings={() => settingsContext.openSettings()}
            openFeedback={() => setFeedbackOpen(true)}
            openApiKeys={() => setApiKeysOpen(true)}
            container={headerRef}
          />
          <div ref={snackbarRootRef} />
        </Box>
        <Feedback open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        <GlobalSettings open={settingsOpen} setOpen={setSettingsOpen} section={settingsSection} />
        <ApiKeysDialog open={apiKeysOpen} setOpen={setApiKeysOpen} />
        <DisclaimerModal disclaimerStatus={disclaimerStatus} setDisclaimerStatus={setDisclaimerStatus} />
        <GlobalSettingsProvider value={settingsContext}>
          <Content />
        </GlobalSettingsProvider>
      </Box>
      <AdminLoggedInAsBanner />
      {(user?.isAdmin || isLoggedInAs) && <SuperSpeedLoginAs />}
    </>
  )
}

const LoginError = ({ onRetry, isRetrying }: { onRetry: () => void; isRetrying: boolean }) => {
  const { t } = useTranslation()

  return (
    <Container sx={{ mt: '4rem' }} maxWidth="sm">
      <Box display="flex" flexDirection="column" alignItems="center" gap={2}>
        <Typography variant="h5" component="h2">
          {t('common:fetchError')}
        </Typography>
        <Button variant="contained" onClick={onRetry} disabled={isRetrying}>
          {isRetrying ? <CircularProgress size={20} /> : t('common:retryMessage')}
        </Button>
      </Box>
    </Container>
  )
}

const Content = () => {
  const location = useLocation()
  const { user, isLoading, isError, refetch, isFetching } = useCurrentUser()
  const providesMain = useMatches().some((match) => (match.handle as { providesMain?: boolean } | undefined)?.providesMain)

  const view = resolveContentView({
    isLoading,
    isError,
    user,
    onNoAccessPage: location.pathname.includes('/noaccess'),
  })

  if (view === 'redirect') return <Navigate to={getRedirect(user)} />

  if (view === 'loading' || view === 'error') {
    return (
      <PageMain>
        {view === 'loading' && <HYLoadingSpinner />}
        {view === 'error' && (
          <>
            <NotificationBanner />
            <LoginError onRetry={() => refetch()} isRetrying={isFetching} />
          </>
        )}
      </PageMain>
    )
  }

  // Pages whose route sets handle.providesMain render their own main landmark (the chat keeps its sidebar outside it)
  if (providesMain) {
    return (
      <Box sx={{ flex: 1 }}>
        <Outlet />
      </Box>
    )
  }

  return (
    <PageMain>
      <Outlet />
    </PageMain>
  )
}

export default App
