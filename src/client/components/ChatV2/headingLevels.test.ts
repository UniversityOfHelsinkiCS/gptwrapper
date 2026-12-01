import { describe, expect, test } from 'vitest'
import { contentHeadingLevel, minHeadingDepth, nestHeadings } from './headingLevels'
import type { Root } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

const parseMarkdown = (text: string) => unified().use(remarkParse).parse(text) as Root

const depths = (markdown: string, messageLevel: number) =>
  nestHeadings(parseMarkdown(markdown), messageLevel).children.flatMap((node) => (node.type === 'heading' ? [node.depth] : []))

describe('heading levels', () => {
  test('minHeadingDepth finds the shallowest heading, also inside a blockquote', () => {
    expect(minHeadingDepth(parseMarkdown('### a\n\n> ## b\n\n#### c'))).toBe(2)
    expect(minHeadingDepth(parseMarkdown('no headings, # not one in `code`'))).toBe(undefined)
  })

  test('the shallowest heading is one level below the message and the others keep their relative depth', () => {
    expect(contentHeadingLevel(3, 3, 3)).toBe(4)
    expect(contentHeadingLevel(4, 3, 3)).toBe(5)
    expect(depths('### a\n\n#### b\n\n### c', 2)).toEqual([3, 4, 3])
    expect(depths('# a\n\n## b', 3)).toEqual([4, 5])
  })

  test('levels stop at 6', () => {
    expect(depths('# a\n\n## b\n\n### c\n\n#### d', 3)).toEqual([4, 5, 6, 6])
  })
})
