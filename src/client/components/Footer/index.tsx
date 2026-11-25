import { Box, Chip, Typography, Link, type Theme } from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink } from 'react-router-dom'
import toskaColor from '../../assets/toscalogo_color.svg'
import { formatDistanceToNow } from 'date-fns'
import { locales } from '../../locales/locales'
import useCurrentUser from '../../hooks/useCurrentUser'
import { useUnseenReleasesCount } from '../../hooks/useChangelog'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { accessibleTextColor } from '../../theme'

const footerLinkSx = {
  alignSelf: 'flex-start',
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 24,
  color: (theme: Theme) => accessibleTextColor(theme, 'primary'),
  textDecorationColor: 'currentColor',
  textUnderlineOffset: '2px',
  fontWeight: 600,
} as const

const Footer = () => {
  const { t, i18n } = useTranslation()
  const { user } = useCurrentUser()
  const unseenReleasesCount = useUnseenReleasesCount()

  const uptime = formatDistanceToNow(user?.lastRestart ?? Date.now(), { locale: locales[i18n.language] })
  const serverVersion = user?.serverVersion
  const clientVersion = import.meta.env.VITE_VERSION as string | undefined

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 2,
      }}
    >
      <Link flex={1} href="https://toska.dev" target="_blank" rel="noopener" underline="hover">
        <img src={toskaColor} width="100%" alt={t('footer:toska')} />
      </Link>
      <Box flex={2} sx={{ display: 'flex', flexDirection: 'column' }}>
        <Typography variant="caption">{t('footer:server', { version: serverVersion })}</Typography>
        <Typography variant="caption">{t('footer:client', { version: clientVersion })}</Typography>
        <Typography variant="caption">{t('footer:uptime', { uptime })}</Typography>
        <Link component={RouterLink} to="/changelog" variant="caption" underline="always" sx={{ ...footerLinkSx, gap: 0.75 }}>
          {t('footer:changelog')}
          {unseenReleasesCount > 0 && (
            <Chip
              component="span"
              label={unseenReleasesCount}
              aria-label={
                unseenReleasesCount === 1
                  ? t('accessibility:unseenReleasesOne', { count: unseenReleasesCount })
                  : t('accessibility:unseenReleases', { count: unseenReleasesCount })
              }
              size="small"
              sx={(theme) => {
                const bg = accessibleTextColor(theme, 'primary')
                return {
                  height: 20,
                  minWidth: 20,
                  borderRadius: 10,
                  bgcolor: bg,
                  color: theme.palette.getContrastText(bg),
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  lineHeight: 1,
                  fontVariantNumeric: 'tabular-nums',
                  cursor: 'inherit',
                  '& .MuiChip-label': { px: 0.75 },
                }
              }}
            />
          )}
        </Link>
        <Link
          href="https://github.com/UniversityOfHelsinkiCS/gptwrapper/blob/main/documentation/accessibility-statement.md"
          target="_blank"
          rel="noopener"
          variant="caption"
          underline="always"
          sx={{ ...footerLinkSx, gap: 0.5 }}
        >
          {t('footer:accessibilityStatement')}
          <OpenInNewIcon sx={{ fontSize: '1em' }} aria-hidden="true" />
          <Box component="span" sx={visuallyHidden}>
            {t('accessibility:opensInNewTab')}
          </Box>
        </Link>
        {serverVersion !== clientVersion && <Typography variant="caption">{t('footer:mismatch')}</Typography>}
      </Box>
    </Box>
  )
}

export default Footer
