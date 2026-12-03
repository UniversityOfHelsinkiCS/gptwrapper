import ArrowDropDown from '@mui/icons-material/ArrowDropDown'
import Check from '@mui/icons-material/Check'
import Close from '@mui/icons-material/Close'
import { Button, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { baseName, parentPath } from '../../util/myFiles/paths'

/**
 * The viewer's heading: the open file's name, with its full path in a tooltip. With two or more files in the chat it is
 * a menu button (▾) listing them, the open one checked: picking one switches to it, and each can be removed from the
 * chat, with its ✕ (mouse) or Delete / Backspace on the focused item (keyboard; the ✕ is not focusable, so the arrow
 * keys move between files as in any menu). The menu stays open while files are removed, so the last one can be removed
 * too. With one file the name is plain heading text, followed by a ✕ button that removes it from the chat (closing the
 * viewer). `onFocusFallback` is called when the menu closes without its button (one file left), to put the focus somewhere.
 * The full path, shown in the tooltip, is also in a visually hidden element with the id `pathId`, for the keyboard and
 * screen readers (the viewer region is described by it).
 */
const FileTitleMenu = ({
  titleId,
  pathId,
  path,
  files,
  onSwitch,
  onRemove,
  onFocusFallback,
}: {
  titleId: string
  pathId: string
  path: string
  files: string[]
  onSwitch: (path: string) => void
  onRemove: (path: string) => void
  onFocusFallback: () => void
}) => {
  const { t } = useTranslation()
  const menuId = useId()
  const hintId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const name = baseName(path)
  const hasMenu = files.length >= 2
  const menuOpen = open && files.length > 0
  const named = (file: string) => ({ name: baseName(file), interpolation: { escapeValue: false } })

  // Once the menu has closed, the focus goes back to its button (or elsewhere when the button is gone), unless a file
  // was picked: the viewer takes the focus then.
  const restoreFocus = useRef(false)
  const close = () => {
    restoreFocus.current = true
    setOpen(false)
  }
  const onExited = () => {
    if (!restoreFocus.current) return
    restoreFocus.current = false
    if (buttonRef.current?.isConnected) buttonRef.current.focus()
    else onFocusFallback()
  }

  const switchTo = (file: string) => {
    restoreFocus.current = file === path
    setOpen(false)
    if (file !== path) onSwitch(file)
  }

  // Removing an item moves the focus to the one now at its place (or the last one).
  const remove = (file: string) => {
    const index = files.indexOf(file)
    const remaining = files.filter((other) => other !== file)
    onRemove(file)
    if (remaining.length === 0) return
    const next = remaining[Math.min(index, remaining.length - 1)]
    requestAnimationFrame(() => document.getElementById(`${menuId}-${remaining.indexOf(next)}`)?.focus())
  }

  const onItemKeyDown = (event: KeyboardEvent, file: string) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    event.preventDefault()
    event.stopPropagation()
    remove(file)
  }

  // With the menu, the tooltip is on the button, which takes the focus; the heading is not clipped (no `noWrap`), so
  // the button's focus outline shows in full, and the button's label truncates instead. The heading, not the button,
  // takes the negative margin that lines the text up: on the button it would make the heading 8px narrower than the
  // button, and the button's `maxWidth: 100%` would then cut the name even with room to spare.
  const heading = hasMenu ? (
    <Typography id={titleId} component="h2" variant="subtitle1" fontWeight={600} sx={{ minWidth: 0, display: 'flex', whiteSpace: 'nowrap', ml: -1 }}>
      <Tooltip title={path} describeChild>
        <Button
          ref={buttonRef}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          endIcon={<ArrowDropDown />}
          onClick={() => setOpen(true)}
          data-testid="file-viewer-files-button"
          sx={{ font: 'inherit', textTransform: 'none', color: 'inherit', maxWidth: '100%', minWidth: 0, px: 1 }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
        </Button>
      </Tooltip>
    </Typography>
  ) : (
    <>
      <Tooltip title={path} describeChild>
        <Typography id={titleId} component="h2" variant="subtitle1" fontWeight={600} noWrap sx={{ minWidth: 0 }}>
          {name}
        </Typography>
      </Tooltip>
      {files.length === 1 && (
        <Tooltip title={t('fileViewer:removeFile', named(path))}>
          <IconButton size="small" onClick={() => onRemove(path)} data-testid="file-viewer-remove-file" sx={{ flexShrink: 0 }}>
            <Close fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </>
  )

  return (
    <>
      {heading}
      {parentPath(path) && (
        <span id={pathId} style={visuallyHidden}>
          {path}
        </span>
      )}
      {(hasMenu || menuOpen) && (
        <span id={hintId} hidden>
          {t('fileViewer:filesMenuHint')}
        </span>
      )}
      <Menu
        open={menuOpen}
        anchorEl={() => buttonRef.current ?? document.getElementById(titleId)!}
        onClose={close}
        disableRestoreFocus
        slotProps={{ list: { id: menuId, 'aria-label': t('fileViewer:filesMenu') }, transition: { onExited } }}
        data-testid="file-viewer-files-menu"
      >
        {files.map((file, index) => {
          const current = file === path
          return (
            <MenuItem
              key={file}
              id={`${menuId}-${index}`}
              role="menuitemradio"
              aria-checked={current}
              selected={current}
              aria-keyshortcuts="Delete Backspace"
              // On each item, not the menu: screen readers read an item's description whenever it gets the focus.
              aria-describedby={hintId}
              onClick={() => switchTo(file)}
              onKeyDown={(event) => onItemKeyDown(event, file)}
              data-testid="file-viewer-files-item"
              data-path={file}
              sx={{ maxWidth: 400 }}
            >
              <ListItemIcon>{current && <Check fontSize="small" />}</ListItemIcon>
              <ListItemText
                primary={baseName(file)}
                secondary={parentPath(file) || t('myFiles:title')}
                slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
                sx={{ minWidth: 0 }}
              />
              {/* Mouse only: the keyboard removes with Delete, which keeps the arrow keys moving between files. */}
              <Tooltip title={t('fileViewer:removeFile', named(file))}>
                <IconButton
                  size="small"
                  edge="end"
                  tabIndex={-1}
                  aria-hidden
                  onClick={(event) => {
                    event.stopPropagation()
                    remove(file)
                  }}
                  data-testid="file-viewer-files-remove"
                  sx={{ ml: 1 }}
                >
                  <Close fontSize="small" />
                </IconButton>
              </Tooltip>
            </MenuItem>
          )
        })}
      </Menu>
    </>
  )
}

export default FileTitleMenu
