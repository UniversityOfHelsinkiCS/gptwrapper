import * as React from 'react'
import Menu from '@mui/material/Menu'
import { Box, useTheme } from '@mui/material'
import MenuItem from '@mui/material/MenuItem'
import Divider from '@mui/material/Divider'
import ListItemText from '@mui/material/ListItemText'
import ListItemIcon from '@mui/material/ListItemIcon'
import SettingsIcon from '@mui/icons-material/Settings'
import MenuIcon from '@mui/icons-material/Menu'
import InfoIcon from '@mui/icons-material/Info'
import ReviewsIcon from '@mui/icons-material/Reviews'
import LanguageIcon from '@mui/icons-material/Language'
import { OutlineButtonBlack, TextButton } from './ChatV2/general/Buttons'
import { useMediaQuery } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Locale } from '@shared/lang'
import { useLocation, useNavigate } from 'react-router-dom'
import useCurrentUser from '../hooks/useCurrentUser'
import { AdminPanelSettings, BarChart, Key, Logout } from '@mui/icons-material'
import apiClient from '../util/apiClient'
import { useIsEmbedded } from '../contexts/EmbeddedContext'
import { isManagementPage } from './BackToChatButton'
import safeLocalStorage from '../util/safeLocalStorage'
import { SHORT_VIEWPORT } from '../theme'

export default function GlobalMenu({
  openDisclaimer,
  openSettings,
  openFeedback,
  openApiKeys,
  container,
}: {
  openDisclaimer: () => void
  openSettings: () => void
  openFeedback: () => void
  openApiKeys: () => void
  container?: React.RefObject<HTMLElement | null> | (() => HTMLElement | null)
}) {
  const { t, i18n } = useTranslation()
  const { user } = useCurrentUser()
  const [anchorEl, setAnchorEl] = React.useState<null | HTMLElement>(null)

  const navigate = useNavigate()
  const { pathname } = useLocation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  // embedded chat always shows a collapsed sidebar, the menu is placed at its bottom and shows only the essential items
  const inSidebar = useIsEmbedded()
  const MenuButton = inSidebar ? TextButton : OutlineButtonBlack

  const open = Boolean(anchorEl)
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget)
  }
  const handleClose = () => {
    setAnchorEl(null)
  }
  const handleLanguageChange = (newLanguage: keyof Locale) => {
    if (i18n.language === newLanguage) return
    i18n.changeLanguage(newLanguage)
    safeLocalStorage.setItem('lang', newLanguage)
  }

  const languageButtonSx = (lang: string) => ({
    fontWeight: i18n.language === lang ? 'bold' : 'normal',
    textDecoration: i18n.language === lang ? 'underline' : 'none',
  })

  const languageAriaLabel = (lang: string) => {
    const label = t(`accessibility:languageMenu:${lang}`)
    return i18n.language === lang ? `${label}, ${t('common:selected')}` : label
  }

  return (
    <Box
      sx={
        inSidebar
          ? { position: 'fixed', bottom: 20, left: 0, width: 'var(--sidebar-width-collapsed)', display: 'flex', justifyContent: 'center' }
          : {
              position: isManagementPage(pathname) ? 'absolute' : 'fixed',
              zIndex: 999,
              top: isMobile ? 10 : 20,
              right: isMobile ? 15 : 'calc(20px + var(--global-menu-right-offset, 0px))',
              [SHORT_VIEWPORT]: { position: 'absolute' },
            }
      }
    >
      <MenuButton
        id="basic-button"
        aria-label={t('accessibility:globalMenu')}
        data-testid="global-menu-button"
        aria-controls={open ? 'basic-menu' : undefined}
        aria-haspopup="true"
        aria-expanded={open ? 'true' : undefined}
        onClick={handleClick}
        sx={inSidebar ? { px: 'var(--sidebar-collapsed-button-padding, .8rem)' } : undefined}
      >
        <MenuIcon sx={{ color: 'text.primary' }} fontSize={isMobile || inSidebar ? 'small' : 'medium'} />
      </MenuButton>
      <Menu
        id="basic-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        container={typeof container === 'function' ? container : () => container?.current ?? null}
        {...(inSidebar && {
          anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
          transformOrigin: { vertical: 'bottom', horizontal: 'left' },
        })}
        slotProps={{
          list: {
            'aria-labelledby': 'basic-button',
          },
          paper: {
            sx: {
              boxShadow: '2px 2px 12px rgba(0,0,0,0.1)',
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: '1.25rem',
            },
            elevation: 1,
          },
        }}
      >
        {!inSidebar && (
          <MenuItem
            data-testid="open-global-settings-button"
            onClick={() => {
              openSettings()
              handleClose()
            }}
            aria-haspopup="dialog"
          >
            <ListItemIcon>
              <SettingsIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('settings')}</ListItemText>
          </MenuItem>
        )}
        <MenuItem
          data-testid="open-disclaimer-button"
          aria-haspopup="dialog"
          onClick={() => {
            openDisclaimer()
            handleClose()
          }}
        >
          <ListItemIcon>
            <InfoIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('about_service')}</ListItemText>
        </MenuItem>
        {!inSidebar && [
          <MenuItem
            key="feedback"
            aria-haspopup="dialog"
            onClick={() => {
              openFeedback()
              handleClose()
            }}
          >
            <ListItemIcon>
              <ReviewsIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('feedback:giveFeedback')}</ListItemText>
          </MenuItem>,
          // TODO: show to all users once backend is ready, upd 23.10.2026: showing to all
          <MenuItem
            key="api-keys"
            data-testid="open-api-keys-button"
            aria-haspopup="dialog"
            onClick={() => {
              openApiKeys()
              handleClose()
            }}
          >
            <ListItemIcon>
              <Key fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('apiKeys:menuLabel')}</ListItemText>
          </MenuItem>,
          user?.isStatsViewer && (
            <MenuItem
              key="statistics"
              onClick={() => {
                navigate('/statistics')
                handleClose()
              }}
            >
              <ListItemIcon>
                <BarChart fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('courseStats')}</ListItemText>
            </MenuItem>
          ),
          user?.isAdmin && (
            <MenuItem
              key="admin"
              onClick={() => {
                navigate('/admin')
                handleClose()
              }}
            >
              <ListItemIcon>
                <AdminPanelSettings fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('admin')}</ListItemText>
            </MenuItem>
          ),
          user?.isCourseCreator && (
            <MenuItem
              key="course-creator"
              onClick={() => {
                navigate('/course-creator')
                handleClose()
              }}
            >
              <ListItemIcon>
                <AdminPanelSettings fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('courseCreator:title')}</ListItemText>
            </MenuItem>
          ),
        ]}

        <MenuItem
          onClick={() => {
            handleLogout()
          }}
        >
          <ListItemIcon>
            <Logout fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('logout')}</ListItemText>
        </MenuItem>

        <Divider />
        <ListItemIcon sx={{ display: 'inline-flex', verticalAlign: 'middle', minWidth: 'auto', marginLeft: 1.5, marginRight: 0.5 }}>
          <LanguageIcon fontSize="small" />
        </ListItemIcon>
        <MenuItem
          aria-label={languageAriaLabel('fi')}
          onClick={() => handleLanguageChange('fi')}
          sx={{ ...languageButtonSx('fi'), ml: 1, display: 'inline-flex', verticalAlign: 'middle', fontSize: 'small' }}
        >
          {t('fi')}
        </MenuItem>
        <Divider orientation="vertical" flexItem sx={{ display: 'inline-flex', verticalAlign: 'middle' }} />
        <MenuItem
          aria-label={languageAriaLabel('en')}
          onClick={() => handleLanguageChange('en')}
          sx={{ ...languageButtonSx('en'), display: 'inline-flex', verticalAlign: 'middle', fontSize: 'small' }}
        >
          {t('en')}
        </MenuItem>
        <Divider orientation="vertical" flexItem sx={{ display: 'inline-flex', verticalAlign: 'middle' }} />
        <MenuItem
          aria-label={languageAriaLabel('sv')}
          onClick={() => handleLanguageChange('sv')}
          sx={{ ...languageButtonSx('sv'), mr: 1.5, display: 'inline-flex', verticalAlign: 'middle', fontSize: 'small' }}
        >
          {t('sv')}
        </MenuItem>
      </Menu>
    </Box>
  )
}

const handleLogout = async () => {
  try {
    const res = await apiClient.get('/users/logout')
    window.location.href = res.data.url
  } catch (error) {
    console.error('Error logging out:', error)
  }
}
