import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useCreateUserRagIndexMutation } from './api'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, Link, MenuItem, Select, TextField } from '@mui/material'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import { BlueButton, OutlineButtonBlue } from '../ChatV2/general/Buttons'
import { InfoBox } from '../common/InfoBox'
import { useTranslation } from 'react-i18next'
import { RAG_LANGUAGES } from '@shared/lang'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import { enqueueSnackbar } from '../common/Snackbar'
import { focusFirstInvalidField, useFormError } from '../common/accessibility/FormError'

const RAG_NAME_MIN_LENGTH = 5

export const RagCreator = ({ onCreated }: { onCreated?: (indexId: number) => void }) => {
  const { t } = useTranslation()
  const createUserIndexMutation = useCreateUserRagIndexMutation()
  const [indexName, setIndexName] = useState('')
  const [language, setLanguage] = useState<'Finnish' | 'English' | 'Swedish'>('English')
  const [open, setOpen] = useState(false)
  const [nameError, setNameError] = useFormError()

  const handleClose = () => {
    setNameError(null)
    setOpen(false)
  }

  return (
    <>
      <Button variant="contained" aria-haspopup="dialog" onClick={() => setOpen(true)} data-testid="createNewRagButton" sx={{ mb: 1 }}>
        {t('rag:createNewIndex')}
      </Button>
      <Dialog open={open} onClose={handleClose} aria-labelledby="rag-creator-title">
        <form
          noValidate
          onSubmit={async (event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault()
            event.stopPropagation()
            if (indexName.trim().length < RAG_NAME_MIN_LENGTH) {
              const form = event.currentTarget
              flushSync(() => setNameError(t('rag:nameTooShort', { min: RAG_NAME_MIN_LENGTH }), { announce: false }))
              focusFirstInvalidField(form)
              return
            }
            let newIndex: Awaited<ReturnType<typeof createUserIndexMutation.mutateAsync>>
            try {
              newIndex = await createUserIndexMutation.mutateAsync({ name: indexName, language })
            } catch {
              enqueueSnackbar(t('rag:createIndexError'), { variant: 'error' })
              return
            }
            setIndexName('')
            if (onCreated) {
              onCreated(newIndex.id)
              announceToScreenReader(t('rag:createIndexSuccess', { kokoelma: indexName }))
            }
            handleClose()
          }}
        >
          <DialogTitle id="rag-creator-title">{t('rag:createNewIndex')}</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <InfoBox severity="info">
              {t('rag:creatorInfo')}{' '}
              <Link
                href="https://github.com/UniversityOfHelsinkiCS/gptwrapper/blob/main/documentation/rag.md"
                target="_blank"
                rel="noopener noreferrer"
                color="inherit"
              >
                {t('rag:readMoreAboutRag')}
              </Link>
            </InfoBox>
            <InfoBox severity="success" icon={<LightbulbOutlinedIcon fontSize="small" />}>
              {t('rag:creatorLanguageTip')}
            </InfoBox>
            <TextField
              label={t('rag:nameLabel')}
              variant="outlined"
              value={indexName}
              onChange={(e) => {
                setIndexName(e.target.value)
                if (nameError && e.target.value.trim().length >= RAG_NAME_MIN_LENGTH) setNameError(null)
              }}
              error={!!nameError}
              helperText={nameError}
              fullWidth
              required
              slotProps={{
                htmlInput: { minLength: RAG_NAME_MIN_LENGTH, maxLength: 100, 'data-testid': 'ragIndexNameInput' },
              }}
              sx={{ mt: '1rem' }}
            />
            <FormControl fullWidth>
              <InputLabel id="language-label">{t('rag:language')}</InputLabel>
              <Select
                labelId="language-label"
                id="language-select"
                value={language}
                label={t('rag:language')}
                data-testid="ragIndexLanguageInput"
                inputProps={{ 'aria-labelledby': 'language-label' }}
                onChange={(e) => setLanguage(e.target.value as (typeof RAG_LANGUAGES)[number])}
              >
                <MenuItem value={RAG_LANGUAGES[0]} data-testid="ragIndexLanguageOptionFinnish">
                  {t('rag:finnish')}
                </MenuItem>
                <MenuItem value={RAG_LANGUAGES[1]}>{t('rag:swedish')}</MenuItem>
                <MenuItem value={RAG_LANGUAGES[2]}>{t('rag:english')}</MenuItem>
              </Select>
            </FormControl>
          </DialogContent>
          <DialogActions>
            <OutlineButtonBlue onClick={handleClose} data-testid="ragIndexCreateCancel">
              {t('common:cancel')}
            </OutlineButtonBlue>
            <BlueButton color="primary" type="submit" data-testid="ragIndexCreateSubmit">
              {t('rag:createIndex')}
            </BlueButton>
          </DialogActions>
        </form>
      </Dialog>
    </>
  )
}
