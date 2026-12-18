import CloseIcon from '@mui/icons-material/Close'
import {
  Box,
  CircularProgress,
  IconButton,
  InputAdornment,
  Link,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import debounce from 'lodash/debounce'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'

import { getLanguageValue } from '@shared/utils'
import { useSaveDiscussionsMutation } from '../../../hooks/useCourseMutation'
import { CourseViewModal, courseViewLinkId } from '../../ChatV2/CourseView/CourseViewRoutes'
import { consumePendingFocusTarget } from '../../../util/accessibility'
import useChatInstanceSearch, { CHAT_INSTANCE_SEARCH_DEFAULT_LIMIT, CHAT_INSTANCE_SEARCH_MIN_LENGTH } from './useChatInstanceSearch'

const SEARCH_PATH = '/admin/chatinstancesearch'
/** A course's view opens as a modal over the search, which stays as it was */
/** Moves focus to the course view's title when it opens */
const COURSE_VIEW_STATE = { focusId: 'course-view-title' }
const courseViewPath = (courseId: string) => `${SEARCH_PATH}/course/${courseId}`

const ChatInstanceSearch = () => {
  const { t, i18n } = useTranslation()
  const { language } = i18n

  const location = useLocation()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(0)
  const [rowsPerPage, setRowsPerPage] = useState(CHAT_INSTANCE_SEARCH_DEFAULT_LIMIT)

  const setDebounced = useMemo(() => debounce((value: string) => setDebouncedSearch(value.trim()), 300), [])

  useEffect(() => () => setDebounced.cancel(), [setDebounced])

  const handleSearchChange = (value: string) => {
    setSearch(value)
    setPage(0)
    setDebounced(value)
  }

  const clearSearch = () => {
    setDebounced.cancel()
    setSearch('')
    setDebouncedSearch('')
    setPage(0)
  }

  const {
    results: chatInstances,
    count,
    isFetching,
  } = useChatInstanceSearch({ search: debouncedSearch, language, limit: rowsPerPage, offset: page * rowsPerPage })

  const openCourseView = (courseId: string) => navigate(courseViewPath(courseId), { state: COURSE_VIEW_STATE })

  // The course view modal closed: focus returns to the course's link that opened it
  useEffect(() => {
    consumePendingFocusTarget()
  }, [location.pathname])
  const saveDiscussionsMutation = useSaveDiscussionsMutation()

  const hasQuery = debouncedSearch.length >= CHAT_INSTANCE_SEARCH_MIN_LENGTH

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <TextField
          value={search}
          onChange={(event) => handleSearchChange(event.target.value)}
          label={t('admin:chatInstanceSearchPlaceholder')}
          size="small"
          sx={{ width: 360, maxWidth: '100%' }}
          slotProps={{
            inputLabel: { shrink: true },
            input: {
              endAdornment: search ? (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={clearSearch} aria-label={t('common:close')}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : null,
            },
          }}
        />

        {hasQuery && isFetching && <CircularProgress size={24} aria-label={t('accessibility:loading')} />}
      </Box>

      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {t('admin:chatInstanceSearchLanguageHint')}
      </Typography>

      {!hasQuery && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          {t('admin:chatInstanceSearchHint')}
        </Typography>
      )}

      {hasQuery && !isFetching && chatInstances?.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          {t('admin:chatInstanceSearchNoResults')}
        </Typography>
      )}

      {hasQuery && !!chatInstances?.length && (
        <TableContainer component={Paper} sx={{ mt: 2 }}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 'bold' }}>{t('stats:courseCodes')}</TableCell>
                <TableCell sx={{ fontWeight: 'bold' }}>{t('stats:courseNameInfo')}</TableCell>
                <TableCell sx={{ fontWeight: 'bold' }}>{t('stats:courseTerms')}</TableCell>
                <TableCell align="center" sx={{ fontWeight: 'bold' }}>
                  {t('course:isReseachCourse')}
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {chatInstances.map((chatInstance) => (
                <TableRow key={chatInstance.id} onClick={() => openCourseView(chatInstance.id)} sx={{ cursor: 'pointer' }} hover>
                  <TableCell align="left">
                    <Typography>{chatInstance.codes.join(', ')}</Typography>
                  </TableCell>
                  <TableCell align="left">
                    <Link
                      component={RouterLink}
                      id={courseViewLinkId(chatInstance.id)}
                      to={courseViewPath(chatInstance.id)}
                      state={COURSE_VIEW_STATE}
                      onClick={(event) => event.stopPropagation()}
                      sx={{ textAlign: 'left' }}
                    >
                      <Typography component="span">{getLanguageValue(chatInstance.name, language)}</Typography>
                    </Link>
                  </TableCell>
                  <TableCell align="left">
                    <Typography>{chatInstance.terms.map((term) => getLanguageValue(term.label, language)).join(', ')}</Typography>
                  </TableCell>
                  <TableCell align="center" onClick={(e) => e.stopPropagation()}>
                    <Switch
                      checked={chatInstance.saveDiscussions}
                      disabled={saveDiscussionsMutation.isPending && saveDiscussionsMutation.variables?.chatId === chatInstance.id}
                      slotProps={{ input: { 'aria-label': `${t('course:isReseachCourse')}: ${getLanguageValue(chatInstance.name, language)}` } }}
                      onChange={(_, checked) =>
                        window.confirm(
                          t(checked ? 'course:saveDiscussions' : 'course:unsaveDiscussions', { course: getLanguageValue(chatInstance.name, language) }),
                        ) && saveDiscussionsMutation.mutate({ chatId: chatInstance.id, saveDiscussions: checked })
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination
            component="div"
            rowsPerPageOptions={[25, 50, 100]}
            count={count ?? -1}
            rowsPerPage={rowsPerPage}
            page={page}
            onPageChange={(_event, newPage) => setPage(newPage)}
            onRowsPerPageChange={(event) => {
              setRowsPerPage(parseInt(event.target.value, 10))
              setPage(0)
            }}
            labelRowsPerPage={t('admin:rowsPerPage')}
          />
        </TableContainer>
      )}
      <Routes>
        <Route path="course/:viewCourseId/*" element={<CourseViewModal root={SEARCH_PATH} />} />
      </Routes>
    </Box>
  )
}

export default ChatInstanceSearch
