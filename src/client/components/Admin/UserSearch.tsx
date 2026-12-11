import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { enqueueSnackbar } from '../common/Snackbar'
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import useResetUsageMutation from '../../hooks/useResetUsageMutation'
import useUsageEnforcement from '../../hooks/useUsageEnforcement'
import { UserBudgetBonusEditor } from './UserBudgetBonusEditor'
import useUserSearch from '../../hooks/useUserSearch'

import type { User } from '../../types'
import useResponsibilityUserSearch from '../../hooks/useResponsibilityUserSearch'
import useEnrolmentUserSearch from '../../hooks/useEnrolmentUserSearch'
import { SearchResultsAnnouncer } from '../common/accessibility/StatusAnnouncer'
import safeLocalStorage from '../../util/safeLocalStorage'

const handleLoginAs = (user: User) => () => {
  safeLocalStorage.setItem('adminLoggedInAs', user.id)
  safeLocalStorage.setItem('adminLoggedInAsUser', JSON.stringify(user))
  window.location.reload()
}

const UserTable = ({ users }: { users: User[] }) => {
  const resetUsage = useResetUsageMutation()
  const enforcement = useUsageEnforcement()

  const onResetUsage = (userId: string) => {
    try {
      resetUsage.mutate(userId)
      enqueueSnackbar('User usage reset, please refresh the browser to see the change!', { variant: 'success' })
    } catch (error: any) {
      enqueueSnackbar(error.message, { variant: 'error' })
    }
  }

  const { t } = useTranslation()

  if (!users || users.length === 0) return null

  return (
    <Box my={2}>
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>
                <Typography variant="h6" component="span">
                  <b>{t('admin:username')}</b>
                </Typography>
              </TableCell>
              <TableCell align="left">
                <Typography variant="h6" component="span">
                  <b>{t('admin:lastName')}</b>
                </Typography>
              </TableCell>
              <TableCell align="left">
                <Typography variant="h6" component="span">
                  <b>{t('admin:firstNames')}</b>
                </Typography>
              </TableCell>
              <TableCell align="left">
                <Typography variant="h6" component="span">
                  <b>{t('admin:studentNumber')}</b>
                </Typography>
              </TableCell>
              <TableCell align="left">
                <Typography variant="h6" component="span">
                  <b>{t('admin:email')}</b>
                </Typography>
              </TableCell>
              <TableCell align="left">
                <Typography variant="h6" component="span">
                  <b>{t('admin:usage')}</b>
                </Typography>
              </TableCell>
              <TableCell>
                <Typography variant="h6" component="span">
                  <b>{t('admin:actions')}</b>
                </Typography>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell component="th" scope="row">
                  <Typography variant="h6" component="span">
                    {user.username}
                  </Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="h6" component="span">
                    {user.lastName}
                  </Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="h6" component="span">
                    {user.firstNames}
                  </Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="h6" component="span">
                    {user.studentNumber}
                  </Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="h6" component="span">
                    {user.primaryEmail}
                  </Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="h6" component="span">
                    {user.usage}
                  </Typography>
                </TableCell>
                <TableCell>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                    <Button variant="outlined" onClick={handleLoginAs(user)}>
                      {t('admin:loginAsButton')}
                    </Button>
                    {enforcement === 'tokens' && user.usage > 0 && (
                      <Button variant="outlined" onClick={() => onResetUsage(user.id)}>
                        {t('admin:resetTokens')}
                      </Button>
                    )}
                    {enforcement === 'cost' && <UserBudgetBonusEditor user={user} />}
                  </Box>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

const ActionUserTable = ({
  users,
  actionText,
  drawActionComponent,
}: {
  users: User[] | any
  actionText: string
  drawActionComponent: (user: User | any) => any
}) => {
  const { t } = useTranslation()
  if (!users || users.length === 0) return null

  // the action column is first so that the button stays visible on narrow screens
  const headers = [actionText, t('admin:lastName'), t('admin:firstNames'), t('admin:email'), t('admin:studentNumber'), t('admin:username')]

  return (
    <Box my={2} sx={{ maxWidth: '100%', minWidth: 0, overflow: 'auto' }}>
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              {headers.map((header) => (
                <TableCell key={header} align="left">
                  <Typography variant="body2" component="span" fontWeight="bold">
                    {header}
                  </Typography>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>{drawActionComponent(user)}</TableCell>
                <TableCell component="th" scope="row">
                  <Typography variant="body2">{user.lastName}</Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="body2">{user.firstNames}</Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="body2">{user.primaryEmail}</Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="body2">{user.studentNumber}</Typography>
                </TableCell>
                <TableCell align="left">
                  <Typography variant="body2">{user.username}</Typography>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}
const UserSearch = () => {
  const [search, setSearch] = useState('')
  const { users, isLoading, isFetching, refetch } = useUserSearch(search)
  const inputRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()

  useEffect(() => {
    if (search && search.length > 4) {
      refetch()
    }
  }, [search])

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus()
    }
  }, [])

  return (
    <Box sx={{ mt: 1 }}>
      <TextField label={t('admin:searchUsers')} value={search} onChange={(v) => setSearch(v.currentTarget.value)} inputRef={inputRef} />

      {search.length > 2 && search.length < 5 && <div>{t('admin:typeMore')}</div>}

      {isLoading && <div>Loading...</div>}
      <SearchResultsAnnouncer isSearching={isFetching} resultCount={search.length > 4 ? users?.length : undefined} />
      {users && <UserTable users={users} />}
    </Box>
  )
}
//a component which allows users to be searched in order to perform some kind of action with the user
export const ActionUserSearch = ({ actionText, drawActionComponent }: { actionText: string; drawActionComponent: (user: any) => any }) => {
  const [search, setSearch] = useState('')
  const { users, isLoading, isFetching, refetch } = useUserSearch(search)
  const { t } = useTranslation()

  useEffect(() => {
    if (search && search.length > 4) {
      refetch()
    }
  }, [search])

  return (
    <Box>
      <TextField
        variant="standard"
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        label={t('admin:searchUsers')}
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: { 'data-testid': 'enrolment-user-search-input' } as InputHTMLAttributes<HTMLInputElement>,
        }}
      />

      {search.length > 2 && search.length < 5 && <div>{t('admin:typeMore')}</div>}

      {isLoading && <div>Loading...</div>}
      <SearchResultsAnnouncer isSearching={isFetching} resultCount={search.length > 4 ? users?.length : undefined} />
      {users && <ActionUserTable users={users} actionText={actionText} drawActionComponent={drawActionComponent} />}
    </Box>
  )
}

//component that also allows an action to be done on a user, by an admin or by an user that is responsible for a course
export const ResponsibilityActionUserSearch = ({
  actionText,
  drawActionComponent,
  courseId,
  autoFocus,
}: {
  actionText: string
  drawActionComponent: (user: any) => any
  courseId: string
  /** Moves focus to the search field when the search is opened */
  autoFocus?: boolean
}) => {
  const [search, setSearch] = useState('')
  const { users, isLoading, isFetching, refetch } = useResponsibilityUserSearch(search, courseId)
  const { t } = useTranslation()

  useEffect(() => {
    if (search && search.length > 4) {
      refetch()
    }
  }, [search])

  return (
    <Box>
      <TextField
        variant="standard"
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoFocus={autoFocus}
        label={t('admin:searchUsers')}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'aria-describedby': 'teachers-header' } }}
      />

      {search.length > 2 && search.length < 5 && <div>{t('admin:typeMore')}</div>}

      {isLoading && <div>Loading...</div>}
      <SearchResultsAnnouncer isSearching={isFetching} resultCount={search.length > 4 ? users?.length : undefined} />
      {users && <ActionUserTable users={users} actionText={actionText} drawActionComponent={drawActionComponent} />}
    </Box>
  )
}

export const EnrolmentActionUserSearch = ({
  actionText,
  drawActionComponent,
  courseId,
  autoFocus,
}: {
  actionText: string
  drawActionComponent: (user: any) => any
  courseId: string
  /** Moves focus to the search field when the search is opened */
  autoFocus?: boolean
}) => {
  const [search, setSearch] = useState('')
  const { users, isLoading, isFetching, refetch } = useEnrolmentUserSearch(search, courseId)
  const { t } = useTranslation()

  useEffect(() => {
    if (search && search.length > 4) {
      refetch()
    }
  }, [search])

  return (
    <Box>
      <TextField
        variant="standard"
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoFocus={autoFocus}
        label={t('admin:searchUsers')}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'aria-describedby': 'students-header' } }}
      />

      {search.length > 2 && search.length < 5 && <div>{t('admin:typeMore')}</div>}

      {isLoading && <div>Loading...</div>}
      <SearchResultsAnnouncer isSearching={isFetching} resultCount={search.length > 4 ? users?.length : undefined} />
      {users && <ActionUserTable users={users} actionText={actionText} drawActionComponent={drawActionComponent} />}
    </Box>
  )
}
export default UserSearch
