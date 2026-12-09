import { describe, expect, test } from 'vitest'
import { focusAfterDelete, type FocusFolder } from './deleteFocus'

const folder = (path: string, files: string[] = [], subfolders: FocusFolder[] = []): FocusFolder => ({
  path,
  files: files.map((name) => ({ path: `${path}/${name}` })),
  subfolders,
})

const week1 = folder('Course/week1', ['c.md'])
const week2 = folder('Course/week2')
const course = folder('Course', ['a.md', 'b.md', 'c.md'], [week1, week2])
const other = folder('Other', ['x.md'])
const outputs = folder('Outputs', ['out.md'])
const groups = { added: [course, other], assistant: [outputs], rootFiles: [{ path: 'loose.md' }, { path: 'single.md' }] }

describe('focusAfterDelete', () => {
  test('a file goes to the next file in its folder, then the previous one, then the folder and its parents', () => {
    expect(focusAfterDelete({ path: 'Course/b.md', kind: 'file' }, groups)).toEqual([
      'delete-file:Course/c.md',
      'delete-file:Course/a.md',
      'toggle:Course',
      'delete-folder:Course',
      'section:added',
    ])
    expect(focusAfterDelete({ path: 'Course/week1/c.md', kind: 'file' }, groups)).toEqual([
      'toggle:Course/week1',
      'delete-folder:Course/week1',
      'toggle:Course',
      'delete-folder:Course',
      'section:added',
    ])
  })

  test('the last file goes to the previous one', () => {
    expect(focusAfterDelete({ path: 'Course/c.md', kind: 'file' }, groups)[0]).toBe('delete-file:Course/b.md')
  })

  test('a file outside folders goes to its neighbour, then the section', () => {
    expect(focusAfterDelete({ path: 'loose.md', kind: 'file' }, groups)).toEqual(['delete-file:single.md', 'section:added'])
  })

  test("a file in the assistant's folders falls back to that section", () => {
    expect(focusAfterDelete({ path: 'Outputs/out.md', kind: 'file' }, groups)).toEqual(['toggle:Outputs', 'delete-folder:Outputs', 'section:assistant'])
  })

  test('a folder goes to the next folder in the same list, then the previous one, then its parents', () => {
    expect(focusAfterDelete({ path: 'Course/week1', kind: 'directory' }, groups)).toEqual([
      'delete-folder:Course/week2',
      'toggle:Course',
      'delete-folder:Course',
      'section:added',
    ])
    expect(focusAfterDelete({ path: 'Other', kind: 'directory' }, groups)).toEqual(['delete-folder:Course', 'section:added'])
  })
})
